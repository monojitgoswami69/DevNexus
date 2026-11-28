import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, RawTableAccess, SourceFile } from "@/lib/pipeline/types";
import { literalText, nearestAncestor, spanOf, walk } from "@/lib/pipeline/ast-engine";

// ─── ORM query builder table access (Drizzle / Knex) ─────────────────────────

/**
 * Detects ORM query-builder method calls and maps them to READS_FROM /
 * WRITES_TO table accesses. Only detects unambiguous chained patterns:
 *
 *   db.select().from(users)           — .from(identifier) on a call chain → READ
 *   db.insert(users).values(...)      — .insert(identifier) on a call chain → WRITE
 *   db.update(users).set(...)         — .update(identifier) on a call chain → WRITE
 *
 * Does NOT detect generic Model.findAll()/create() patterns — those method
 * names are too common and produce false positives.
 */
export function collectOrmQueryAccess(
  root: TSNode,
  filePath: string,
  enclosingFunction: (n: TSNode) => string | null,
): RawTableAccess[] {
  const found = new Map<string, RawTableAccess>();

  walk(root, (n) => {
    if (n.type !== "call_expression") return;

    const callee = n.childForFieldName("function");
    if (!callee || callee.type !== "member_expression") return;

    const prop = callee.childForFieldName("property")?.text;
    if (!prop) return;

    // Only match .from/.insert/.update when the object is itself a call
    // expression — i.e., this is a chained query builder call like
    // db.select().from(table). This filters out Array.from() and similar.
    const obj = callee.childForFieldName("object");
    if (!obj || obj.type !== "call_expression") return;

    if (prop !== "from" && prop !== "insert" && prop !== "update") return;

    const args = n.childForFieldName("arguments");
    const arg = args?.namedChild(0);
    if (!arg) return;

    // The table is either a string literal or an identifier (variable name).
    const tableName = literalText(arg) ?? arg.text;
    if (!tableName || tableName.length < 2) return;

    // Skip obvious non-tables.
    if (["Object", "Array", "Promise", "JSON", "Math", "console", "process"].includes(tableName)) return;

    const fnName = enclosingFunction(n);
    const isRead = prop === "from";
    const accessType: RawTableAccess["accessType"] = isRead ? "READ" : "WRITE";
    const key = `${fnName ?? "-"}::${tableName}::${isRead ? "read" : "write"}`;

    const existing = found.get(key);
    if (existing) {
      if (existing.accessType !== accessType) existing.accessType = "READ_WRITE";
    } else {
      found.set(key, {
        tableName, accessType,
        enclosingFunction: fnName, line: n.startPosition.row + 1, filePath,
      });
    }
  });

  return [...found.values()];
}

// ─── ORM model definitions (Sequelize / Mongoose / Drizzle) ──────────────────

const DRIZZLE_TABLE_FNS = new Set([
  "pgTable", "sqliteTable", "mysqlTable", "pgView", "sqliteView", "mysqlView",
]);

/**
 * Recognises ORM model shapes common in Node/Next.js codebases:
 *   sequelize.define("users", { col: { type: ... } })
 *   new Schema({ field: String })  /  mongoose.model("User", schema)
 *   pgTable("users", { id: text("id").primaryKey(), ... })   [Drizzle]
 * Columns come from the object literal keys — never invented.
 */
export function collectOrmModels(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    if (n.type !== "call_expression") return;
    const callee = n.childForFieldName("function");
    const calleeText = callee?.text ?? "";
    const args = n.childForFieldName("arguments");
    if (!args) return;

    const isSequelizeDefine = /\.define$/.test(calleeText);
    const isMongooseModel = /\.model$/.test(calleeText) || /^model$/.test(calleeText);
    const isSchema = /Schema$/.test(calleeText);
    const isDrizzle = callee?.type === "identifier" && DRIZZLE_TABLE_FNS.has(calleeText);

    if (!isSequelizeDefine && !isMongooseModel && !isSchema && !isDrizzle) return;

    let tableName: string | null = null;
    let defObject: TSNode | null = null;

    if (isSchema) {
      defObject = args.namedChild(0)?.type === "object" ? args.namedChild(0) : null;
      const declarator = nearestAncestor(n, new Set(["variable_declarator"]));
      tableName = declarator?.childForFieldName("name")?.text?.replace(/Schema$/i, "") ?? null;
    } else {
      tableName = literalText(args.namedChild(0));
      const second = args.namedChild(1);
      defObject = second?.type === "object" ? second : null;
    }

    if (!tableName) return;

    const columns: { name: string; data_type: string }[] = [];
    if (defObject) {
      for (const pair of defObject.namedChildren) {
        if (pair?.type !== "pair") continue;
        const key = pair.childForFieldName("key")?.text?.replace(/['"]/g, "");
        const valueNode = pair.childForFieldName("value");
        if (!key) continue;

        let dataType = "unknown";
        if (isDrizzle) {
          // Drizzle: id: text('id').primaryKey().notNull()
          // Unwrap the chained calls to find the innermost type function.
          const drizzleCol = unwrapDrizzleCall(valueNode);
          dataType = drizzleCol?.type ?? "unknown";
          // Use the string-literal column name from the innermost call if present.
          const colName = drizzleCol?.name;
          columns.push({
            name: colName ?? key,
            data_type: dataType.replace(/\s+/g, " ").slice(0, 80),
          });
          continue;
        }
        if (valueNode?.type === "object") {
          for (const inner of valueNode.namedChildren) {
            if (inner?.type !== "pair") continue;
            if (inner.childForFieldName("key")?.text?.replace(/['"]/g, "") === "type") {
              dataType = inner.childForFieldName("value")?.text ?? "unknown";
              break;
            }
          }
        } else if (valueNode) {
          dataType = valueNode.text;
        }
        columns.push({ name: key, data_type: dataType.replace(/\s+/g, " ").slice(0, 80) });
      }
    }

    if (!columns.length) return;

    let engine = "SQL";
    if (isSchema || isMongooseModel) engine = "MongoDB";
    else if (isDrizzle) engine = calleeText.startsWith("pg") ? "PostgreSQL" : calleeText.startsWith("sqlite") ? "SQLite" : calleeText.startsWith("mysql") ? "MySQL" : "SQL";

    out.tableDefinitions.push({
      tableName,
      engineHint: engine,
      columns,
      span: spanOf(n),
      filePath: file.path,
      origin: "orm",
    });
  });
}

/**
 * Drizzle column values are chained calls: text('id').primaryKey().notNull()
 * Walks down the chain to find the innermost call_expression whose function
 * is a bare identifier — that identifier is the column type function name.
 */
function unwrapDrizzleCall(valueNode: TSNode | null): { name: string; type: string } | null {
  let cur: TSNode | null = valueNode;
  while (cur && cur.type === "call_expression") {
    const fn = cur.childForFieldName("function");
    if (!fn) break;

    if (fn.type === "identifier") {
      const args = cur.childForFieldName("arguments");
      const nameArg = args?.namedChild(0);
      const colName = literalText(nameArg);
      return { name: colName ?? fn.text, type: fn.text };
    }

    if (fn.type === "member_expression") {
      cur = fn.childForFieldName("object");
      continue;
    }
    break;
  }
  return null;
}
