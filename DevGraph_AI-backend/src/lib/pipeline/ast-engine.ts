/**
 * Tree-sitter WASM engine.
 *
 * Loads real grammars and exposes parsed syntax trees. Grammar WASM binaries
 * ship with @vscode/tree-sitter-wasm and are resolved from node_modules at
 * runtime, so nothing needs to be copied into the public directory.
 *
 * Runs in the Node.js analyzer, for both HTTP jobs and terminal analyses.
 */

import { createRequire } from "module";
import { Parser, Language, type Node as TSNode, type Tree } from "web-tree-sitter";
import type { SourceLanguage } from "@/lib/pipeline/types";

const require = createRequire(import.meta.url);

const GRAMMAR_FILE: Record<SourceLanguage, string> = {
  javascript: "tree-sitter-javascript.wasm",
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  python: "tree-sitter-python.wasm",
};

let initPromise: Promise<void> | null = null;
const languageCache = new Map<SourceLanguage, Language>();

/** Parser.init() must run exactly once per process. */
async function ensureInit(): Promise<void> {
  if (!initPromise) {
    initPromise = Parser.init().catch((e) => {
      initPromise = null; // allow retry on transient failure
      throw e;
    });
  }
  return initPromise;
}

export async function loadLanguage(lang: SourceLanguage): Promise<Language> {
  await ensureInit();
  const cached = languageCache.get(lang);
  if (cached) return cached;

  const wasmPath = require.resolve(
    `@vscode/tree-sitter-wasm/wasm/${GRAMMAR_FILE[lang]}`,
  );
  const language = await Language.load(wasmPath);
  languageCache.set(lang, language);
  return language;
}

export interface ParsedTree {
  tree: Tree;
  root: TSNode;
  language: SourceLanguage;
  /** True when the grammar reported an actionable syntax error. */
  hasErrors: boolean;
}

/**
 * Tree-sitter's default is a 32KB source limit per parse; raise it so whole
 * files parse in one pass. Files above `maxBytes` are rejected outright rather
 * than silently half-parsed — the caller decides what to do.
 */
const MAX_PARSE_BYTES = 2_000_000;

function hasTsxSyntaxError(root: TSNode): boolean {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.isMissing) return true;
    if (node.isError) {
      // The TSX grammar can flag a bare ampersand in otherwise valid JSX text.
      // Tree-sitter still retains the enclosing element and its expressions.
      if (node.parent?.type !== "jsx_element" || !/^&(?=\s|$)[^<>{}&]*$/.test(node.text)) return true;
      continue;
    }
    if (node.hasError) {
      for (const child of node.children) {
        if (child?.hasError || child?.isMissing) pending.push(child);
      }
    }
  }
  return false;
}

export async function parseSource(
  source: string,
  lang: SourceLanguage,
): Promise<ParsedTree | null> {
  if (Buffer.byteLength(source, "utf8") > MAX_PARSE_BYTES) return null;

  const language = await loadLanguage(lang);
  const parser = new Parser();
  try {
    parser.setLanguage(language);
    const tree = parser.parse(source);
    if (!tree) return null;
    return {
      tree,
      root: tree.rootNode,
      language: lang,
      hasErrors: lang === "tsx" ? hasTsxSyntaxError(tree.rootNode) : tree.rootNode.hasError,
    };
  } finally {
    // Parser instances hold WASM memory — always release.
    parser.delete();
  }
}

// ─── Language routing ─────────────────────────────────────────────────────────

/** Extensions we can actually parse. Anything else is not a source file. */
const EXTENSION_LANGUAGE: Record<string, SourceLanguage> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "tsx", // JSX needs the tsx grammar; the js grammar rejects it
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  py: "python",
  pyi: "python",
};

/**
 * Routes a file to its parser purely by extension — the single source of truth
 * for language dispatch. Returns null for files we do not parse.
 */
export function languageForPath(filePath: string): SourceLanguage | null {
  const base = filePath.split("/").pop() ?? filePath;
  const dot = base.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = base.slice(dot + 1).toLowerCase();
  return EXTENSION_LANGUAGE[ext] ?? null;
}

// ─── Node helpers ─────────────────────────────────────────────────────────────

/** Tree-sitter rows are 0-based; the node schema's line_range is 1-based. */
export function spanOf(node: TSNode): { start: number; end: number } {
  return {
    start: node.startPosition.row + 1,
    end: node.endPosition.row + 1,
  };
}

/** Strips one layer of matching quotes from a string-literal node's text. */
export function literalText(node: TSNode | null | undefined): string | null {
  if (!node) return null;
  const raw = node.text;
  const first = raw[0];
  if ((first === '"' || first === "'" || first === "`") && raw.endsWith(first) && raw.length >= 2) {
    return raw.slice(1, -1);
  }
  // Python f/r/b prefixes
  const m = raw.match(/^[a-zA-Z]{0,2}(['"])([\s\S]*)\1$/);
  if (m?.[2] !== undefined) return m[2];
  return raw;
}

/** Walks up to find the nearest enclosing node of one of the given types. */
export function nearestAncestor(node: TSNode, types: Set<string>): TSNode | null {
  let cur: TSNode | null = node.parent;
  while (cur) {
    if (types.has(cur.type)) return cur;
    cur = cur.parent;
  }
  return null;
}

/** Depth-first walk over named nodes, with an early-exit predicate. */
export function walk(node: TSNode, visit: (n: TSNode) => boolean | void): void {
  const stack: TSNode[] = [node];
  while (stack.length) {
    const cur = stack.pop()!;
    if (visit(cur) === false) continue; // false = do not descend
    const children = cur.namedChildren;
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (child) stack.push(child);
    }
  }
}

/**
 * Cyclomatic complexity from real AST branch nodes rather than word matching —
 * so `if` inside a string or comment no longer inflates the score.
 */
const BRANCH_TYPES = new Set([
  // shared
  "if_statement", "for_statement", "while_statement", "case", "catch_clause",
  "conditional_expression", "ternary_expression",
  // javascript / typescript
  "for_in_statement", "for_of_statement", "do_statement", "switch_case",
  "catch", "optional_chain",
  // python
  "elif_clause", "for_in_clause", "except_clause", "if_clause",
  "boolean_operator", "assert_statement", "match_statement", "case_clause",
]);

const LOGICAL_OPERATORS = new Set(["&&", "||", "??", "and", "or"]);

export function computeCyclomatic(node: TSNode): number {
  let complexity = 1;
  walk(node, (n) => {
    if (BRANCH_TYPES.has(n.type)) {
      complexity++;
      return;
    }
    // Short-circuit operators add a branch each.
    if (n.type === "binary_expression" || n.type === "boolean_operator") {
      const op = n.childForFieldName("operator")?.text;
      if (op && LOGICAL_OPERATORS.has(op)) complexity++;
    }
  });
  return complexity;
}
