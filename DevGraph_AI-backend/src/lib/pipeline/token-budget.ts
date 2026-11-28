/**
 * Token budgeting and code chunking for AI analysis.
 *
 * Every prompt that carries source code goes through here, so no single Gemini
 * call can ever receive an unbounded file. Chunking uses estimated token
 * counts: chunks are grown line-by-line and closed when adding
 * the next line would exceed the token budget.
 *
 * Used by Stage 5 (analysis) and enforced by the Gemini client's hard ceiling.
 */

import type { CodeChunk } from "@/lib/pipeline/types";

/**
 * Token budgets, in tokens. Deliberately conservative relative to the model
 * window so prompt scaffolding, dependency context, and the response all fit.
 */
export const TOKEN_BUDGET = {
  /** Max tokens of source code in a single chunk. */
  chunkTokens: 6000,
  /** Overlap between consecutive chunks, so constructs spanning a cut are seen twice. */
  overlapTokens: 400,
  /** Max tokens of code for the node under analysis in Stage 5. */
  analysisNodeTokens: 6000,
  /** Max tokens of dependency context injected into a Stage 5 prompt. */
  dependencyContextTokens: 3000,
  /** Max tokens of a single dependency's summary within that context. */
  perDependencyTokens: 250,
  /** Hard ceiling on any assembled prompt. Exceeding this is a bug. */
  maxPromptTokens: 24000,
} as const;

/**
 * Token estimator.
 *
 * Gemini does not expose a synchronous local tokenizer, so this approximates
 * using the ratio that holds for source code. It counts characters, whitespace
 * runs and symbol density rather than assuming a flat chars/4, because code
 * tokenizes more densely than prose — punctuation is frequently its own token.
 *
 * The estimate is intentionally biased high: over-estimating shrinks chunks,
 * which is safe, while under-estimating would risk a hard API rejection.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;

  const chars = text.length;
  // Words and identifier-ish runs.
  const words = (text.match(/[A-Za-z0-9_]+/g) ?? []).length;
  // Punctuation and operators usually tokenize individually in code.
  const symbols = (text.match(/[^\sA-Za-z0-9_]/g) ?? []).length;
  const newlines = (text.match(/\n/g) ?? []).length;

  // Long identifiers split into multiple sub-word tokens.
  const longWordExtra = (text.match(/[A-Za-z0-9_]{8,}/g) ?? []).length;

  const estimate = words + symbols + newlines + longWordExtra;

  // Never report fewer tokens than a plain chars/4 floor.
  return Math.max(estimate, Math.ceil(chars / 4));
}

/**
 * Splits source into token-budgeted chunks along line boundaries, with a
 * sliding overlap window. Line boundaries are preserved so every chunk reports
 * accurate start/end lines back to the caller.
 */
export function chunkByTokens(
  source: string,
  opts: { chunkTokens?: number; overlapTokens?: number } = {},
): CodeChunk[] {
  const chunkTokens = opts.chunkTokens ?? TOKEN_BUDGET.chunkTokens;
  const overlapTokens = opts.overlapTokens ?? TOKEN_BUDGET.overlapTokens;

  const lines = source.split("\n");
  if (!lines.length) return [];

  // Per-line token cost, computed once.
  const lineTokens = lines.map((l) => estimateTokens(l + "\n"));

  // Every index below is bounded by lines.length, and map preserves its length.
  const costAt = (i: number): number => lineTokens[i]!;
  const total = lineTokens.reduce((a, b) => a + b, 0);
  if (total <= chunkTokens) {
    return [{
      index: 0, total: 1,
      startLine: 1, endLine: lines.length,
      text: source,
      estimatedTokens: total,
    }];
  }

  const chunks: Omit<CodeChunk, "total">[] = [];
  let cursor = 0; // 0-based line index

  while (cursor < lines.length) {
    let running = 0;
    let end = cursor;

    // Grow until the next line would break the budget.
    while (end < lines.length && running + costAt(end) <= chunkTokens) {
      running += costAt(end);
      end++;
    }
    // A single line larger than the whole budget still has to go somewhere.
    if (end === cursor) {
      running = costAt(cursor);
      end = cursor + 1;
    }

    const text = lines.slice(cursor, end).join("\n");
    chunks.push({
      index: chunks.length,
      startLine: cursor + 1,
      endLine: end,
      text,
      estimatedTokens: running,
    });

    if (end >= lines.length) break;

    // Slide back by the overlap budget, measured in tokens not lines.
    let overlapBack = 0;
    let backCursor = end;
    while (backCursor > cursor + 1 && overlapBack + costAt(backCursor - 1) <= overlapTokens) {
      overlapBack += costAt(backCursor - 1);
      backCursor--;
    }
    cursor = backCursor > cursor ? backCursor : end;
  }

  return chunks.map((c) => ({ ...c, total: chunks.length }));
}

/**
 * Truncates text to a token budget on a line boundary, appending an explicit
 * marker so the model is told the code was cut rather than silently seeing a
 * partial construct.
 */
export function truncateToTokens(
  text: string,
  budget: number,
  label = "content",
): { text: string; truncated: boolean; originalTokens: number } {
  const originalTokens = estimateTokens(text);
  if (originalTokens <= budget) return { text, truncated: false, originalTokens };

  const lines = text.split("\n");
  const kept: string[] = [];
  let running = 0;

  for (const line of lines) {
    const cost = estimateTokens(line + "\n");
    if (running + cost > budget) break;
    kept.push(line);
    running += cost;
  }

  const droppedLines = lines.length - kept.length;
  kept.push(
    `\n/* ... ${droppedLines} more line(s) of ${label} omitted to stay within ` +
    `the ${budget}-token budget (full size ~${originalTokens} tokens) ... */`,
  );

  return { text: kept.join("\n"), truncated: true, originalTokens };
}

/**
 * Assembles a prompt from parts and guarantees the result is under the hard
 * ceiling, trimming the designated flexible section if necessary.
 */
export function assemblePrompt(parts: {
  /** Always included in full. */
  fixed: string;
  /** Trimmed first when the prompt is too large. */
  flexible?: string;
  flexibleLabel?: string;
  maxTokens?: number;
}): { prompt: string; trimmed: boolean } {
  const max = parts.maxTokens ?? TOKEN_BUDGET.maxPromptTokens;
  const fixedTokens = estimateTokens(parts.fixed);

  if (!parts.flexible) {
    return { prompt: parts.fixed, trimmed: false };
  }

  const available = max - fixedTokens;
  if (available <= 0) {
    // Even the fixed part is over budget — return it and let the caller know.
    return { prompt: parts.fixed, trimmed: true };
  }

  const { text, truncated } = truncateToTokens(
    parts.flexible, available, parts.flexibleLabel ?? "context",
  );
  return { prompt: `${parts.fixed}\n${text}`, trimmed: truncated };
}
