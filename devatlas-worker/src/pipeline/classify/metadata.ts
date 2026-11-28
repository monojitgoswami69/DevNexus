import { isGraphHttpMethod } from "../../../../shared/http-methods";
import type { FileParseResult, RawFunction } from "../types";
import type { APIEndpointGraphNode } from "../../../../shared/graph-types";
import type { Stage1Output } from "../stage1-ast";

export function normaliseMethod(
  method: string,
): APIEndpointGraphNode["method"] | null {
  const m = method.toUpperCase();
  return isGraphHttpMethod(m) ? m : null;
}

/**
 * Visibility from real language conventions: a leading underscore in Python,
 * and export status in JS/TS (an unexported function is module-private).
 */
export function functionVisibility(fn: RawFunction): "public" | "private" {
  if (fn.name.startsWith("_") || fn.name.startsWith("#")) return "private";
  return fn.isExported ? "public" : "private";
}

export function resolveEngine(hint: string | null, parsed: FileParseResult): string {
  if (hint && hint !== "SQL") return hint;

  // Infer the concrete engine from the driver actually imported.
  const sources = parsed.imports.map((i) => (i.source.split("/")[0] ?? "").toLowerCase());
  if (sources.includes("pg") || sources.includes("postgres") || sources.includes("psycopg2") || sources.includes("asyncpg")) return "PostgreSQL";
  if (sources.includes("mysql") || sources.includes("mysql2") || sources.includes("pymysql")) return "MySQL";
  if (sources.includes("mongoose") || sources.includes("mongodb") || sources.includes("pymongo")) return "MongoDB";
  if (sources.includes("sqlite3") || sources.includes("better-sqlite3")) return "SQLite";
  if (sources.includes("redis") || sources.includes("ioredis")) return "Redis";
  if (sources.includes("sqlalchemy")) return "SQL (SQLAlchemy)";
  return hint ?? "unknown";
}

export function detectServiceLanguage(stage1: Stage1Output): string {
  const counts = new Map<string, number>();
  for (const p of stage1.parsed) {
    const lang = p.file.language === "python" ? "Python"
      : p.file.language === "typescript" || p.file.language === "tsx" ? "TypeScript"
      : "JavaScript";
    counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }
  if (!counts.size) return "unknown";
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  // Report a mixed repo honestly rather than picking one.
  return sorted[1] && sorted[1][1] > 0
    ? sorted.map(([l]) => l).join("/")
    : sorted[0]?.[0] ?? "unknown";
}

/** Port is read from source, and is null when it genuinely is not there. */
export function detectPort(stage1: Stage1Output): number | null {
  const patterns = [
    /\.listen\s*\(\s*(\d{2,5})/,
    /PORT\s*(?:\|\||\?\?)\s*(\d{2,5})/,
    /port\s*[:=]\s*(\d{2,5})/i,
    /uvicorn\.run\([^)]*port\s*=\s*(\d{2,5})/,
    /--port[ =](\d{2,5})/,
  ];
  for (const parsed of stage1.parsed) {
    for (const re of patterns) {
      const m = parsed.file.content.match(re);
      if (m) {
        const port = Number(m[1]);
        if (port > 0 && port <= 65535) return port;
      }
    }
  }
  return null;
}

// ─── tested_by, from files that actually exist ────────────────────────────────

const TEST_PATH = /(^|\/)(tests?|__tests__|spec)\//i;

const TEST_FILE = /\.(test|spec)\.[jt]sx?$|^test_.*\.py$|_test\.py$/i;

/**
 * Builds name -> test file paths using AST-level data: a function is
 * "tested" only if a test file actually calls it (callee name match) or
 * explicitly imports it. No regex word matching.
 */
export function buildTestIndex(stage1: Stage1Output): Map<string, string[]> {
  const index = new Map<string, string[]>();

  const testFiles = stage1.parsed.filter((p) => {
    const base = p.file.path.split("/").pop() ?? "";
    return TEST_PATH.test(p.file.path) || TEST_FILE.test(base);
  });
  if (!testFiles.length) return index;

  const allNames = new Set<string>();
  for (const p of stage1.parsed) for (const f of p.functions) allNames.add(f.name);

  for (const test of testFiles) {
    // Collect callee names from the test file's parsed functions.
    const callees = new Set<string>();
    for (const fn of test.functions) {
      for (const c of fn.callees) callees.add(c.split(".").pop()!);
    }
    // Collect imported names — explicit import means the test references it.
    const importedNames = new Set<string>();
    for (const imp of test.imports) {
      for (const name of imp.names) importedNames.add(name);
    }

    for (const name of allNames) {
      if (name.length < 3) continue;
      if (callees.has(name) || importedNames.has(name)) {
        const list = index.get(name) ?? [];
        if (!list.includes(test.file.path)) list.push(test.file.path);
        index.set(name, list);
      }
    }
  }
  return index;
}

// ─── Excerpts ─────────────────────────────────────────────────────────────────

/** Real source text for a node's span — used as Gemini input, never persisted. */
export function excerpt(content: string, start: number, end: number): string {
  const lines = content.split("\n");
  const from = Math.max(0, start - 1);
  const to = Math.min(lines.length, end);
  return lines.slice(from, to).join("\n");
}
