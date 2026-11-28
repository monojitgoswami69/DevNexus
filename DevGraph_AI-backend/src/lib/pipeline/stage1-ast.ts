/**
 * Stage 1 — AST parsing.
 *
 * Routes each file to its language parser by extension and returns raw
 * candidate entities. This is the only place language dispatch happens.
 */

import { languageForPath } from "@/lib/pipeline/ast-engine";
import { parseJsTs } from "@/lib/pipeline/js-ts-adapter";
import { parsePython } from "@/lib/pipeline/python-adapter";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";

export function toSourceFile(path: string, content: string): SourceFile | null {
  const language = languageForPath(path);
  if (!language) return null;
  return {
    path,
    content,
    language,
    lineCount: content.split("\n").length,
  };
}

export async function parseFile(file: SourceFile): Promise<FileParseResult> {
  switch (file.language) {
    case "python":
      return parsePython(file);
    case "javascript":
    case "typescript":
    case "tsx":
      return parseJsTs(file);
  }
}

export interface Stage1Output {
  parsed: FileParseResult[];
  /** Files that had a parsable extension but failed to parse. */
  failures: { path: string; reason: string }[];
  skipped: string[];
}

/**
 * Parses every file that has a supported extension. Parsing is sequential
 * because each parse allocates WASM memory; concurrency here buys little and
 * risks memory pressure on large repos.
 */
export async function runStage1(
  files: Record<string, string>,
  onProgress?: (done: number, total: number) => void,
): Promise<Stage1Output> {
  const out: Stage1Output = { parsed: [], failures: [], skipped: [] };

  const entries = Object.entries(files);
  const parsable: SourceFile[] = [];

  for (const [path, content] of entries) {
    const sf = toSourceFile(path, content);
    if (!sf) out.skipped.push(path);
    else parsable.push(sf);
  }

  let done = 0;
  for (const file of parsable) {
    try {
      out.parsed.push(await parseFile(file));
    } catch (e) {
      out.failures.push({ path: file.path, reason: String(e) });
    }
    onProgress?.(++done, parsable.length);
  }

  return out;
}
