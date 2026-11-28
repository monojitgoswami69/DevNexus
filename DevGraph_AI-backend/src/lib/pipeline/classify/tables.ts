import type { ClassifierContext } from "./context";
import type { DBTableColumn } from "@/lib/types";
import { resolveEngine } from "./metadata";
import { isSystemTable } from "@/lib/pipeline/sql-extract";
import { tableId } from "./identity";
import type { FrameworkTag } from "@/lib/pipeline/types";
import { resolveFunction } from "./resolution";

export function classifyTables(ctx: ClassifierContext) {
  const { stage1, repoFramework, byId, add, link, commitsFor, serviceNodeId, functionsByName, importBindings } = ctx;
  // ── DBTables from real definitions ──────────────────────────────────────────
  /** Merge definitions of the same table found in multiple places. */
  const tableColumns = new Map<string, { columns: DBTableColumn[]; engine: string; filePath: string; span: { start: number; end: number } }>();

  for (const parsed of stage1.parsed) {
    for (const def of parsed.tableDefinitions) {
      const key = def.tableName.toLowerCase();
      const engine = resolveEngine(def.engineHint, parsed);
      const existing = tableColumns.get(key);
      if (!existing || def.columns.length > existing.columns.length) {
        tableColumns.set(key, {
          columns: def.columns, engine,
          filePath: parsed.file.path, span: def.span,
        });
      }
    }
  }

  // Tables that are only ever accessed, never defined, still deserve a node —
  // but with an empty column list rather than fabricated columns.
  // System tables (pg_*, information_schema, etc.) are skipped — they're not
  // application tables.
  for (const parsed of stage1.parsed) {
    for (const access of parsed.tableAccesses) {
      const key = access.tableName.toLowerCase();
      if (isSystemTable(key)) continue;
      if (!tableColumns.has(key)) {
        tableColumns.set(key, {
          columns: [],
          engine: resolveEngine(null, parsed),
          filePath: parsed.file.path,
          span: { start: access.line, end: access.line },
        });
      }
    }
  }

  for (const [name, info] of tableColumns) {
    const id = tableId(name);
    add({
      node: {
        id,
        name,
        type: "DBTable",
        file_path: info.filePath,
        line_range: { start: info.span.start, end: info.span.end },
        ai_analysis: "",
        commit_history: commitsFor(info.filePath),
        direct_dependents: [],
        direct_dependencies: [],
        engine: info.engine,
        columns: info.columns,
      },
      sourceFile: info.filePath,
      framework: repoFramework.framework as FrameworkTag,
      sourceExcerpt: "",    });
    link(serviceNodeId, id, "CONTAINS");
  }

  // Function -> DBTable access edges, from real parsed accesses.
  // System tables (pg_*, information_schema, etc.) are filtered — no edges.
  for (const parsed of stage1.parsed) {
    for (const access of parsed.tableAccesses) {
      if (!access.enclosingFunction) continue;
      if (isSystemTable(access.tableName)) continue;
      const fnId = resolveFunction(functionsByName, access.enclosingFunction, parsed.file.path, importBindings);
      if (!fnId) continue;
      const dbId = tableId(access.tableName);
      if (!byId.has(dbId)) continue;

      if (access.accessType === "READ" || access.accessType === "READ_WRITE") {
        link(fnId, dbId, "READS_FROM");
      }
      if (access.accessType === "WRITE" || access.accessType === "READ_WRITE") {
        link(fnId, dbId, "WRITES_TO");
      }
    }
  }
}
