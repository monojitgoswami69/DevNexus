/**
 * SQL extraction shared by both language adapters.
 *
 * Reads table access out of string literals that are actually SQL, and reads
 * real column definitions out of CREATE TABLE statements. Columns are only ever
 * reported when they were genuinely parsed from source.
 */

import type { Node as TSNode } from "web-tree-sitter";
import { walk, spanOf } from "@/lib/pipeline/ast-engine";
import type { RawTableAccess, RawTableDefinition } from "@/lib/pipeline/types";

const STRING_NODE_TYPES = new Set(["string", "template_string", "string_literal", "concatenated_string"]);

/** A literal must look like a real statement, not merely contain the word "from". */
const SQL_STATEMENT = /\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/i;

/**
 * Write patterns run first and claim their tables; the plain `FROM` read
 * pattern then skips any table already claimed, so `DELETE FROM users` is a
 * WRITE only and does not also register as a READ.
 */
const WRITE_PATTERNS: RegExp[] = [
  /\bINSERT\s+INTO\s+["'`]?([A-Za-z_][\w.]*)["'`]?/gi,
  /\bUPDATE\s+["'`]?([A-Za-z_][\w.]*)["'`]?\s+SET\b/gi,
  /\bDELETE\s+FROM\s+["'`]?([A-Za-z_][\w.]*)["'`]?/gi,
];

const READ_PATTERNS: RegExp[] = [
  /\bFROM\s+["'`]?([A-Za-z_][\w.]*)["'`]?/gi,
  /\bJOIN\s+["'`]?([A-Za-z_][\w.]*)["'`]?/gi,
];

/** SQL keywords that can follow FROM/JOIN and are not table names. */
const NOT_A_TABLE = new Set(["select", "where", "dual", "values", "set", "table"]);

/** Database system catalogs that are not application tables. */
const SYSTEM_TABLE_PREFIXES = [
  "pg_", "information_schema.", "sqlite_", "mysql.", "sys.", "__",
  "pg_catalog.", "information_schema_",
];

const SYSTEM_TABLE_NAMES = new Set([
  "pg_extension", "pg_indexes", "pg_tables", "pg_views", "pg_class",
  "pg_attribute", "pg_namespace", "pg_type", "pg_proc", "pg_index",
  "pg_sequence", "pg_settings", "pg_database", "pg_roles", "pg_user",
  "pg_description", "pg_constraint", "pg_enum", "pg_range",
  "tables", "columns", "views", "routines", "parameters", "schemata",
  "key_column_usage", "table_constraints", "referential_constraints",
  "vector_search", "text_search", "fts",
]);

export function isSystemTable(name: string): boolean {
  const lower = name.toLowerCase();
  if (SYSTEM_TABLE_NAMES.has(lower)) return true;
  return SYSTEM_TABLE_PREFIXES.some((p) => lower.startsWith(p));
}

export function extractSqlAccesses(
  root: TSNode,
  filePath: string,
  enclosingFunction: (n: TSNode) => string | null,
): RawTableAccess[] {
  const found = new Map<string, RawTableAccess>();

  walk(root, (n) => {
    if (!STRING_NODE_TYPES.has(n.type)) return;
    const text = n.text;
    if (text.length > 5000) return;
    if (!SQL_STATEMENT.test(text)) return;

    const fnName = enclosingFunction(n);
    const line = n.startPosition.row + 1;

    const reads = new Set<string>();
    const writes = new Set<string>();

    for (const re of WRITE_PATTERNS) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const table = normaliseTable(m[1]);
        if (table) writes.add(table);
      }
    }
    for (const re of READ_PATTERNS) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const table = normaliseTable(m[1]);
        // Already a write target (e.g. DELETE FROM users) — not also a read.
        if (table && !writes.has(table)) reads.add(table);
      }
    }

    for (const table of new Set([...reads, ...writes])) {
      const isRead = reads.has(table);
      const isWrite = writes.has(table);
      const accessType: RawTableAccess["accessType"] =
        isRead && isWrite ? "READ_WRITE" : isWrite ? "WRITE" : "READ";

      const key = `${fnName ?? "-"}::${table}`;
      const existing = found.get(key);
      if (existing) {
        // Merge access types across multiple statements in the same function.
        if (existing.accessType !== accessType) existing.accessType = "READ_WRITE";
      } else {
        found.set(key, {
          tableName: table, accessType,
          enclosingFunction: fnName, line, filePath,
        });
      }
    }
  });

  return [...found.values()];
}

/** Exported so Stage 2 can skip system tables when creating DBTable nodes. */
function normaliseTable(raw: string | undefined): string | null {
  if (!raw) return null;
  const table = raw.split(".").pop()!.toLowerCase();
  if (NOT_A_TABLE.has(table) || table.length < 2) return null;
  if (isSystemTable(table)) return null;
  return table;
}

/**
 * Parses CREATE TABLE bodies into real column lists. Only the column name and
 * declared type are taken; nothing is synthesised when the body is unreadable.
 */
export function extractCreateTableDefinitions(root: TSNode, filePath: string): RawTableDefinition[] {
  const defs: RawTableDefinition[] = [];

  walk(root, (n) => {
    if (!STRING_NODE_TYPES.has(n.type)) return;
    const text = n.text;
    if (!/\bCREATE\s+TABLE\b/i.test(text)) return;

    // Locate each CREATE TABLE head, then take its body by balancing parens —
    // a regex cannot do this correctly because types like VARCHAR(64) nest.
    const head = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["'`]?([A-Za-z_][\w.]*)["'`]?\s*\(/gi;
    let m: RegExpExecArray | null;
    while ((m = head.exec(text)) !== null) {
      if (!m[1]) continue;
      const tableName = m[1].split(".").pop()!;
      const bodyStart = m.index + m[0].length; // just past the opening paren
      const bodyEnd = matchingParen(text, bodyStart);
      if (bodyEnd < 0) continue;

      const columns = parseColumnBody(text.slice(bodyStart, bodyEnd));
      if (!columns.length) continue;
      defs.push({
        tableName, engineHint: "SQL", columns,
        span: spanOf(n), filePath, origin: "sql",
      });
      head.lastIndex = bodyEnd;
    }
  });

  return defs;
}

/** Index of the `)` closing the paren that opened just before `start`. */
function matchingParen(text: string, start: number): number {
  let depth = 1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const TABLE_CONSTRAINTS = /^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT|INDEX|KEY)\b/i;

function parseColumnBody(body: string): { name: string; data_type: string }[] {
  const columns: { name: string; data_type: string }[] = [];

  // Split on commas that are not inside parentheses, e.g. VARCHAR(255).
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(current); current = ""; continue; }
    current += ch;
  }
  if (current.trim()) parts.push(current);

  for (const part of parts) {
    const trimmed = part.trim().replace(/\s+/g, " ");
    if (!trimmed || TABLE_CONSTRAINTS.test(trimmed)) continue;
    const m = trimmed.match(/^["'`]?([A-Za-z_]\w*)["'`]?\s+(.+)$/);
    if (!m?.[1] || !m[2]) continue;
    columns.push({ name: m[1], data_type: m[2].slice(0, 80).trim() });
  }
  return columns;
}
