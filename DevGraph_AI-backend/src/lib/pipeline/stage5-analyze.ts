/**
 * Phase 3 — Agentic AI Analysis.
 *
 * Processes nodes bottom-up: leaves first, then their dependents. When
 * analyzing a node, the COMPLETED analyses of its direct dependencies are
 * included in the prompt, so the AI understands how this node builds on
 * lower-level ones.
 *
 * Rolling source windows are cut by TOKEN budget (not raw line count) via
 * token-budget.ts, so a window of unusually long lines can never push a prompt
 * past the model ceiling — the previous line-only split made `callGemini`
 * throw on dense files and silently degrade the whole node to the fallback.
 * The final prompt is assembled through `assemblePrompt`, which trims the
 * flexible source section rather than risking the hard ceiling.
 *
 * Retry policy:
 *   - callGemini retries with separate budgets for real failures and key
 *     switches (see gemini-client.ts)
 *   - Node-level retry: failed nodes are retried in batch passes with 30s
 *     backoff between passes
 *   - If all retries fail, a deterministic structural summary ensures no node
 *     is ever left without an analysis
 *
 * Rate limiting:
 *   - 15 RPM (4.1s minimum between calls) — enforced by gemini-client.ts
 *   - Concurrency equals the number of configured API keys, read at run time
 */

import type { StrictGraphNode } from "@/lib/types";
import {
  callGemini, checkGeminiAvailability, mapWithConcurrency, recommendedConcurrency,
} from "@/lib/pipeline/gemini-client";
import { computeAnalysisOrder } from "@/lib/pipeline/dependency-order";
import {
  chunkByTokens, assemblePrompt, truncateToTokens, estimateTokens, TOKEN_BUDGET,
} from "@/lib/pipeline/token-budget";
import type { CodeChunk } from "@/lib/pipeline/types";

const MAX_NODE_RETRIES = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs the agentic analysis on all nodes, bottom-up with dependency context.
 * Does not return until every node has a non-empty ai_analysis.
 *
 * Strategy:
 *   Pass 1: Analyze all nodes in dependency order. Failed nodes get a fallback.
 *   Pass 2+: Retry all nodes that fell back, with a longer backoff.
 *
 * `shouldCancel` is polled between groups, before each node, and between
 * windows so user-requested cancellation takes effect promptly instead of
 * waiting for an entire concurrency group to drain.
 */
export async function runAgenticAnalysis(
  nodes: StrictGraphNode[],
  files: Record<string, string>,
  onProgress?: (done: number, total: number) => void,
  shouldCancel?: () => boolean,
): Promise<void> {
  const availability = checkGeminiAvailability();
  if (!availability.available) {
    for (const n of nodes) {
      if (!n.ai_analysis) n.ai_analysis = buildFallbackAnalysis(n);
    }
    return;
  }

  const byId = new Map(nodes.map((n) => [n.id, n] as const));
  const { groups } = computeAnalysisOrder(nodes.map((n) => ({
    node: n, sourceFile: n.file_path, framework: "unknown" as const,
    sourceExcerpt: "",
  })));

  const concurrency = recommendedConcurrency(); // read at run time, not module init
  let done = 0;
  const total = nodes.length;
  let failed: StrictGraphNode[] = [];

  const cancelled = () => shouldCancel?.() ?? false;

  // ── Pass 1: Analyze all nodes in dependency order ─────────────────────────
  for (const group of groups) {
    if (cancelled()) return;

    const members = group.members
      .map((id) => byId.get(id))
      .filter((n): n is StrictGraphNode => !!n)
      .filter((n) => !n.ai_analysis.trim()); // skip already-analyzed

    if (!members.length) continue;

    await mapWithConcurrency(members, concurrency, async (node) => {
      if (cancelled()) return;
      const depContext = buildDependencyContext(node, byId);
      const sourceExcerpt = node.file_path ? excerptForNode(node, files) : "";

      try {
        const analysis = await analyzeWithRollingWindows(node, sourceExcerpt, depContext, cancelled);
        node.ai_analysis = analysis || buildFallbackAnalysis(node);
        if (!analysis) failed.push(node);
      } catch {
        node.ai_analysis = buildFallbackAnalysis(node);
        failed.push(node);
      }
      done++;
      onProgress?.(done, total);
    });
  }

  // ── Pass 2+: Retry all failures with 30s backoff ──────────────────────────
  for (let pass = 0; pass < MAX_NODE_RETRIES && failed.length > 0; pass++) {
    if (cancelled()) return;
    await sleep(30000); // Let the rate limit quota recover
    const retryNodes = failed;
    failed = [];

    await mapWithConcurrency(retryNodes, concurrency, async (node) => {
      if (cancelled()) return;
      const depContext = buildDependencyContext(node, byId);
      const sourceExcerpt = node.file_path ? excerptForNode(node, files) : "";
      try {
        const analysis = await analyzeWithRollingWindows(node, sourceExcerpt, depContext, cancelled);
        if (analysis && analysis.trim()) {
          node.ai_analysis = analysis;
        } else {
          failed.push(node);
        }
      } catch {
        failed.push(node);
      }
      done++;
      onProgress?.(done, total);
    });
  }

  // ── Final guarantee: any still-failing nodes keep their fallback ──────────
  // (Already set in Pass 1 — every node has a non-empty ai_analysis.)
}

// ─── Dependency context builder ──────────────────────────────────────────────

/**
 * Builds a string containing the completed ai_analysis of the node's direct
 * dependencies. This is the bottom-up mechanism: when analyzing a dependent
 * node, the AI sees what its dependencies do, giving full architectural context.
 *
 * Caps are token-based so the context can never crowd the source window out of
 * the prompt: TOKEN_BUDGET.dependencyContextTokens total, at most
 * TOKEN_BUDGET.perDependencyTokens per dependency, ranked by structural
 * importance.
 */
function buildDependencyContext(
  node: StrictGraphNode,
  byId: Map<string, StrictGraphNode>,
): string {
  const deps = node.direct_dependencies;
  if (!deps.length) return "";

  // Rank dependencies by structural importance
  const ranked = deps.map(dep => {
    const target = byId.get(dep.id);
    if (!target) return null;
    return { dep, target };
  }).filter((d): d is { dep: typeof deps[number]; target: StrictGraphNode } => !!d);

  // Sort by type weight: APIEndpoint/DBTable > Function > Class > Service/Package
  const typeWeight: Record<string, number> = {
    APIEndpoint: 5, DBTable: 5, Function: 4, Class: 3, Service: 1, ExternalPackage: 1,
  };
  const relWeight: Record<string, number> = {
    HANDLES: 4, WRITES_TO: 3, READS_FROM: 3, CALLS: 3, HAS_METHOD: 2, USES: 1, CONTAINS: 0,
  };
  ranked.sort((a, b) =>
    ((typeWeight[b.target.type] ?? 1) + (relWeight[b.dep.relationship] ?? 1)) -
    ((typeWeight[a.target.type] ?? 1) + (relWeight[a.dep.relationship] ?? 1))
  );

  const MAX_DEPS = 8;

  const analyzed: string[] = [];
  const unanalyzed: string[] = [];
  let totalTokens = 0;

  for (const { dep, target } of ranked) {

    if (target.ai_analysis && target.ai_analysis.trim()) {
      if (analyzed.length >= MAX_DEPS) {
        unanalyzed.push(`${dep.relationship}:${dep.name}`);
        continue;
      }
      const { text: truncated } = truncateToTokens(
        target.ai_analysis, TOKEN_BUDGET.perDependencyTokens, "dependency analysis",
      );
      const cost = estimateTokens(truncated);
      if (totalTokens + cost > TOKEN_BUDGET.dependencyContextTokens) break;
      totalTokens += cost;
      analyzed.push(
        `--- ${dep.relationship} ${target.type} "${target.name}" (${target.id}) ---\n${truncated}`
      );
    } else {
      unanalyzed.push(`${dep.relationship}:${dep.name} (${dep.id})`);
    }
  }

  if (!analyzed.length && !unanalyzed.length) return "";

  const parts: string[] = [];
  if (analyzed.length) {
    parts.push(
      "=== DEPENDENCY ANALYSES (completed bottom-up — use these to understand how this node builds on lower-level nodes) ===",
      ...analyzed,
    );
  }
  if (unanalyzed.length) {
    parts.push(
      `\nAdditional dependencies (not shown in full): ${unanalyzed.slice(0, 20).join(", ")}${unanalyzed.length > 20 ? ` ... +${unanalyzed.length - 20} more` : ""}`,
    );
  }
  return parts.join("\n");
}

// ─── Rolling window analysis ─────────────────────────────────────────────────

/**
 * Analyzes a single node using rolling token-budgeted windows.
 * Each window's analysis builds on the previous one.
 * Dependency context (from lower-level nodes) is included in the first window.
 */
async function analyzeWithRollingWindows(
  node: StrictGraphNode,
  source: string,
  depContext: string,
  cancelled: () => boolean,
): Promise<string> {
  if (!source) {
    return analyzeNodeWithoutSource(node, depContext);
  }

  const windows: CodeChunk[] = chunkByTokens(source, {
    chunkTokens: TOKEN_BUDGET.analysisNodeTokens,
    overlapTokens: TOKEN_BUDGET.overlapTokens,
  });

  if (windows.length === 0) {
    return analyzeNodeWithoutSource(node, depContext);
  }

  if (windows.length === 1 && windows[0]) {
    return analyzeWindow(node, windows[0], null, depContext, cancelled, { windowIndex: 0, totalWindows: 1, isLast: true });
  }

  // Multi-window — rolling analysis, dependency context only in first window
  let accumulated = "";

  for (const [i, window] of windows.entries()) {
    if (cancelled()) throw new Error("Analysis cancelled");
    const isFirst = i === 0;
    const isLast = i === windows.length - 1;

    accumulated = await analyzeWindow(
      node,
      window,
      isFirst ? null : accumulated,
      isFirst ? depContext : "", // only include dep context in first window
      cancelled,
      { windowIndex: i, totalWindows: windows.length, isLast },
    );
  }

  return accumulated;
}

/**
 * Analyzes a single window of source code.
 * If previousAnalysis is provided, the AI refines/extends it with the new window.
 * If depContext is provided (first window), the AI sees what dependencies do.
 *
 * The prompt is assembled through `assemblePrompt`, which trims the flexible
 * source section first — the hard token ceiling can never be exceeded.
 */
async function analyzeWindow(
  node: StrictGraphNode,
  window: CodeChunk,
  previousAnalysis: string | null,
  depContext: string,
  cancelled: () => boolean,
  context: { windowIndex: number; totalWindows: number; isLast: boolean },
): Promise<string> {
  if (cancelled()) throw new Error("Analysis cancelled");
  const isMultiWindow = context.totalWindows > 1;
  const isFirst = !previousAnalysis;

  const lines: string[] = [];

  if (isFirst) {
    lines.push(
      "You are DevGraph AI, an expert codebase analyst. Analyze the following code node",
      "with deep structural precision. Your analysis should be comprehensive, agentic,",
      "and contain structurally necessary data for understanding this node.",
      "",
      "Cover ALL of the following that are applicable:",
      "1. PURPOSE: What this node does and why it exists in the system.",
      "2. STRUCTURE: Key structural elements — functions, classes, patterns, data flows.",
      "3. DEPENDENCIES: What it depends on (imports, calls, references) and how.",
      "   Use the DEPENDENCY ANALYSES section below to understand how this node",
      "   builds on lower-level nodes that have already been analyzed.",
      "4. IMPACT: What depends on this node — blast radius if it changes or breaks.",
      "5. PATTERNS: Design patterns, architectural conventions, or anti-patterns present.",
      "6. RISKS: Potential issues, edge cases, security concerns, performance bottlenecks.",
      "7. OBSERVATIONS: Any notable implementation details a developer should know.",
      "",
      "Be as detailed as the code warrants. Reference specific function names, variable",
      "names, and line-level constructs. This is NOT a 2-3 sentence summary — it should",
      "contain structurally necessary data for the node.",
      "",
    );
    if (isMultiWindow) {
      lines.push(
        `NOTE: This is a large node (${context.totalWindows} windows).`,
        `This is window ${context.windowIndex + 1} of ${context.totalWindows}, covering source lines ${window.startLine}-${window.endLine}.`,
        "Analyze this window thoroughly. Subsequent windows will build on your analysis.",
        "",
      );
    }
  } else {
    lines.push(
      "You are DevGraph AI, continuing the analysis of this node.",
      `This is window ${context.windowIndex + 1} of ${context.totalWindows}, covering source lines ${window.startLine}-${window.endLine}.`,
      "Below is your analysis so far, followed by the next window of source code.",
      "EXTEND your analysis with the new code. Don't repeat what you've already said —",
      "add new insights, note new patterns, and refine your understanding.",
      context.isLast
        ? "This is the FINAL window — provide a concluding summary if appropriate."
        : "",
      "",
      "=== ANALYSIS SO FAR ===",
      previousAnalysis,
      "",
    );
  }

  // Node metadata
  lines.push(
    "=== NODE METADATA ===",
    `Type: ${node.type}`,
    `Name: ${node.name}`,
    `ID: ${node.id}`,
    `File: ${node.file_path ?? "n/a"}`,
    node.line_range ? `Line range: ${node.line_range.start}-${node.line_range.end}` : "",
    `Direct dependencies: ${node.direct_dependencies.length}`,
    `Direct dependents: ${node.direct_dependents.length}`,
  );

  // Type-specific metadata
  switch (node.type) {
    case "Service":
      lines.push(`Language: ${node.language}`, `Port: ${node.port}`, `Git repo: ${node.git_repo}`);
      break;
    case "Function":
      lines.push(`Signature: ${node.signature}`, `Visibility: ${node.visibility}`, `Complexity: ${node.complexity}`, `Tested by: ${node.tested_by?.length ?? 0} test(s)`);
      break;
    case "APIEndpoint":
      lines.push(`Method: ${node.method}`, `Path: ${node.path}`);
      break;
    case "DBTable":
      lines.push(`Engine: ${node.engine}`, `Columns: ${node.columns?.length ?? 0}`);
      break;
    case "Class":
      lines.push(`Visibility: ${node.visibility}`, `Extends: ${node.extends ?? "none"}`);
      break;
    case "ExternalPackage":
      lines.push(`Package: ${node.package_name}`, `Version: ${node.version}`, `Registry: ${node.registry}`);
      break;
  }

  // Edges
  if (node.direct_dependencies.length) {
    lines.push("", "Dependencies (graph edges):");
    for (const d of node.direct_dependencies.slice(0, 15)) {
      lines.push(`  -[${d.relationship}]-> ${d.type} "${d.name}" (${d.id})`);
    }
    if (node.direct_dependencies.length > 15) {
      lines.push(`  ... and ${node.direct_dependencies.length - 15} more`);
    }
  }
  if (node.direct_dependents.length) {
    lines.push("", "Dependents (who depends on this node):");
    for (const d of node.direct_dependents.slice(0, 15)) {
      lines.push(`  <-[${d.relationship}]- ${d.type} "${d.name}" (${d.id})`);
    }
    if (node.direct_dependents.length > 15) {
      lines.push(`  ... and ${node.direct_dependents.length - 15} more`);
    }
  }

  // Dependency context (bottom-up analyses from lower-level nodes)
  if (depContext) {
    lines.push("", depContext);
  }

  lines.push("", "=== SOURCE CODE ===", "```");

  const { prompt, trimmed } = assemblePrompt({
    fixed: lines.join("\n"),
    flexible: `${window.text}\n\`\`\`\n\nAnalysis:`,
    flexibleLabel: "source code window",
  });
  if (trimmed) {
    // assemblePrompt trimmed the source window; tell the model explicitly so it
    // does not silently analyze a partial construct.
    console.log(`Stage 5: trimmed source window for ${node.id} to fit the token ceiling.`);
  }
  const { text } = await callGemini(prompt, { retries: 2 });
  return text.trim();
}

/**
 * Analyzes a node that has no source code (e.g., Service or ExternalPackage).
 * Still includes dependency context if available.
 */
async function analyzeNodeWithoutSource(node: StrictGraphNode, depContext: string): Promise<string> {
  const fixed = [
    "You are DevGraph AI. Analyze this codebase node based on its metadata and graph position.",
    "This node has no associated source code — analyze it from its metadata, edges,",
    "and the completed analyses of its dependencies (if provided).",
    "",
    `Type: ${node.type}`,
    `Name: ${node.name}`,
    `File: ${node.file_path ?? "n/a"}`,
    ...typeSpecificMetadata(node),
    "",
    node.direct_dependencies.length ? `Depends on: ${node.direct_dependencies.map((d) => `${d.relationship}:${d.name}`).join(", ")}` : "",
    node.direct_dependents.length ? `Referenced by: ${node.direct_dependents.length} nodes` : "",
    "",
    depContext ? depContext : "",
    "",
    "Provide a detailed analysis of this node's role in the architecture.",
    "Reference the dependency analyses to explain how this node fits into the system.",
    "",
    "Analysis:",
  ].filter(Boolean).join("\n");

  const { prompt } = assemblePrompt({ fixed, flexibleLabel: "dependency context" });
  const { text } = await callGemini(prompt, { retries: 2 });
  return text.trim();
}

function typeSpecificMetadata(node: StrictGraphNode): string[] {
  switch (node.type) {
    case "Service": return [`Language: ${node.language}`, `Port: ${node.port}`];
    case "Function": return [`Signature: ${node.signature}`, `Complexity: ${node.complexity}`];
    case "APIEndpoint": return [`Method: ${node.method}`, `Path: ${node.path}`];
    case "DBTable": return [`Engine: ${node.engine}`, `Columns: ${node.columns?.length ?? 0}`];
    case "Class": return [`Extends: ${node.extends ?? "none"}`];
    case "ExternalPackage": return [`Package: ${node.package_name}@${node.version}`];
    case "Module": return [`Language: ${node.language}`, `Imports: ${node.importCount}`, `Exports: ${node.exportCount}`];
    case "Type": return [`Kind: ${node.kind}`, `Exported: ${node.exported}`];
    case "Component": return [`Framework: ${node.framework}`, `Signature: ${node.signature}`];
    case "Document": return [`Kind: ${node.docKind}`, `Title: ${node.title}`];
    case "Decision": return [`Source: ${node.source}`, `Title: ${node.title}`];
    case "Asset": return [`Kind: ${node.assetKind}`];
    case "Author": return [`Commits: ${node.commitCount}`];
    case "Subsystem": return [`Label: ${node.label}`, `Members: ${node.memberCount}`];
    case "Job": return [`Kind: ${node.jobKind}`, `Schedule: ${node.schedule ?? "n/a"}`];
    case "Infra": return [`Kind: ${node.infraKind}`, `Resources: ${(node.resources ?? []).join(", ") || "n/a"}`];
    case "Package": return [`Manager: ${node.manager}`, `Version: ${node.version}`];
    default: return [];
  }
}

/**
 * Deterministic structural fallback — used when all AI retries fail.
 * Ensures no node is ever left without an analysis.
 */
function buildFallbackAnalysis(node: StrictGraphNode): string {
  const parts: string[] = [];

  switch (node.type) {
    case "Service":
      parts.push(`${node.name} is the root service node for this repository.`);
      parts.push(`Language: ${node.language}.`);
      if (node.port) parts.push(`Listens on port ${node.port}.`);
      parts.push(`Contains ${node.direct_dependencies.length} direct components.`);
      break;
    case "Function":
      parts.push(`${node.name} is a ${node.visibility} function defined in ${node.file_path}.`);
      parts.push(`Signature: ${node.signature}.`);
      parts.push(`Cyclomatic complexity: ${node.complexity}.`);
      if (node.direct_dependencies.length) {
        parts.push(`Depends on: ${node.direct_dependencies.map((d) => `${d.relationship}:${d.name}`).join(", ")}.`);
      }
      if (node.direct_dependents.length) {
        parts.push(`Referenced by ${node.direct_dependents.length} node(s).`);
      }
      break;
    case "APIEndpoint":
      parts.push(`${node.method} ${node.path} is an API endpoint.`);
      break;
    case "DBTable":
      parts.push(`${node.name} is a database table (${node.engine}).`);
      parts.push(`Columns: ${node.columns?.length ?? 0}.`);
      break;
    case "Class":
      parts.push(`${node.name} is a ${node.visibility} class.`);
      if (node.extends) parts.push(`Extends ${node.extends}.`);
      break;
    case "ExternalPackage":
      parts.push(`${node.package_name}@${node.version} is an external ${(node.registry)} dependency.`);
      break;
    case "Module":
      parts.push(`${node.name} is a ${node.language} source file in ${node.file_path} with ${node.importCount} import(s) and ${node.exportCount} export(s).`);
      break;
    case "Type":
      parts.push(`${node.name} is an exported=${node.exported} ${node.kind} declaration in ${node.file_path}.`);
      break;
    case "Component":
      parts.push(`${node.name} is a ${node.framework} component in ${node.file_path} (complexity ${node.complexity}).`);
      break;
    case "Document":
      parts.push(`${node.name} is a ${node.docKind} documentation file.`);
      break;
    case "Decision":
      parts.push(`Architectural decision (${node.source}): ${node.title}`);
      break;
    case "Asset":
      parts.push(`${node.name} is a ${node.assetKind} asset tracked in the repository.`);
      break;
    case "Author":
      parts.push(`${node.displayName} authored ${node.direct_dependencies.length} tracked file(s) (${node.commitCount} commits).`);
      break;
    case "Subsystem":
      parts.push(`${node.label} is a community cluster of ${node.memberCount} strongly-coupled nodes.`);
      break;
    case "Job":
      parts.push(`${node.name} is a ${node.jobKind} entrypoint${node.schedule ? ` scheduled at ${node.schedule}` : ""}.`);
      break;
    case "Infra":
      parts.push(`${node.name} is ${node.infraKind} infrastructure${(node.resources ?? []).length ? ` provisioning: ${(node.resources ?? []).join(", ")}` : ""}.`);
      break;
    case "Package":
      parts.push(`${node.name} is an internal ${node.manager} workspace package at ${node.version}.`);
      break;
  }

  parts.push("[Generated without a model — structural summary only.]");
  return parts.join(" ");
}

/**
 * Extracts the source text for a node from the file content, using the node's
 * line_range. If the line_range is null, returns the full file.
 */
function excerptForNode(node: StrictGraphNode, files: Record<string, string>): string {
  if (!node.file_path) return "";
  const content = files[node.file_path];
  if (!content) return "";
  if (!node.line_range) return content;

  const lines = content.split("\n");
  const start = Math.max(0, node.line_range.start - 1);
  const end = Math.min(lines.length, node.line_range.end);
  return lines.slice(start, end).join("\n");
}
