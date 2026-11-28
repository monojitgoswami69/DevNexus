import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, RawField, SourceFile } from "@/lib/pipeline/types";
import { spanOf, walk } from "@/lib/pipeline/ast-engine";
import { CLASS_TYPES, decoratorTexts, pythonDocstring } from "./syntax";

/** Read options from the immediate Django Meta body, without executing Python. */
function djangoMeta(body: TSNode | null) {
  const meta = body?.namedChildren.find(node => node?.type === "class_definition" && node.childForFieldName("name")?.text === "Meta");
  if (!meta) return undefined;
  const options = new Map<string, string>();
  for (const statement of meta.childForFieldName("body")?.namedChildren ?? []) {
    const assignment = statement?.type === "expression_statement" ? statement.namedChild(0) : null;
    if (assignment?.type !== "assignment") continue;
    const name = assignment.childForFieldName("left")?.text;
    const value = assignment.childForFieldName("right")?.text;
    if (name && value) options.set(name, value);
  }
  const dbTable = /^(["'])([\w.-]+)\1$/.exec(options.get("db_table") ?? "")?.[2];
  return {
    abstract: options.get("abstract") === "True",
    proxy: options.get("proxy") === "True",
    ...(dbTable !== undefined ? { dbTable } : {}),
  };
}

// ─── Classes ──────────────────────────────────────────────────────────────────

export function collectClasses(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    if (!CLASS_TYPES.has(n.type)) return;
    const name = n.childForFieldName("name")?.text;
    if (!name) return;

    const bases: string[] = [];
    let tableKeyword = false;
    const superclasses = n.childForFieldName("superclasses");
    if (superclasses) {
      for (const arg of superclasses.namedChildren) {
        if (!arg) continue;
        if (arg.type === "identifier" || arg.type === "attribute") bases.push(arg.text);
        else if (arg.type === "keyword_argument") {
          // SQLModel tables are declared as `class User(UserBase, table=True)`.
          // Plain SQLModel subclasses without this marker are request/response
          // schemas, not database tables.
          if (arg.childForFieldName("name")?.text === "table" && arg.childForFieldName("value")?.text === "True") {
            tableKeyword = true;
          }
        }
      }
    }

    const body = n.childForFieldName("body");
    const methodNames: string[] = [];
    const fields: RawField[] = [];

    if (body) {
      for (const stmt of body.namedChildren) {
        if (!stmt) continue;

        if (stmt.type === "function_definition") {
          const mn = stmt.childForFieldName("name")?.text;
          if (mn) methodNames.push(mn);
        } else if (stmt.type === "decorated_definition") {
          const inner = stmt.childForFieldName("definition");
          const mn = inner?.childForFieldName("name")?.text;
          if (mn) methodNames.push(mn);
        } else if (stmt.type === "expression_statement") {
          // Pydantic field:  name: str = "default"   or   name: str
          const expr = stmt.namedChild(0);
          if (!expr) continue;
          if (expr.type === "assignment") {
            const target = expr.childForFieldName("left")?.text;
            const typeNode = expr.childForFieldName("type");
            const value = expr.childForFieldName("right");
            if (target && /^[A-Za-z_]\w*$/.test(target)) {
              fields.push({
                name: target,
                typeAnnotation: typeNode?.text ?? null,
                defaultExpr: value?.text ?? null,
                line: stmt.startPosition.row + 1,
              });
            }
          } else if (expr.type === "type") {
            // bare annotation without assignment
            const parts = expr.text.split(":");
            if (parts.length === 2 && parts[0] !== undefined && parts[1] !== undefined) {
              fields.push({
                name: parts[0].trim(),
                typeAnnotation: parts[1].trim(),
                defaultExpr: null,
                line: stmt.startPosition.row + 1,
              });
            }
          }
        }
      }
    }

    // The class node itself is wrapped when decorated.
    const decorated = n.parent?.type === "decorated_definition" ? n.parent : null;
    const span = spanOf(decorated ?? n);

    const meta = djangoMeta(body);
    out.classes.push({
      ...(meta ? { djangoMeta: meta } : {}),
      name,
      pythonModuleLevel: (decorated ?? n).parent?.type === "module",
      span,
      filePath: file.path,
      extends: bases[0] ?? null,
      bases,
      tableKeyword,
      isExported: !name.startsWith("_"),
      decorators: decorated ? decoratorTexts(decorated) : [],
      methodNames,
      fields,
      docstring: pythonDocstring(body),
    });
  });
}
