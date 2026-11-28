import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { walk } from "@/lib/pipeline/ast-engine";
import { findChildOfType } from "./syntax";

// ─── Exports (plain-Node.js module boundary) ─────────────────────────────────

export function collectExports(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    // ESM: export function foo / export const foo / export { a, b } / export default
    if (n.type === "export_statement") {
      const decl = n.childForFieldName("declaration");
      if (decl) {
        const nameNode = decl.childForFieldName("name");
        if (nameNode) {
          out.exports.push({
            name: nameNode.text, line: n.startPosition.row + 1,
            filePath: file.path, kind: "named",
          });
        } else if (decl.type === "lexical_declaration" || decl.type === "variable_declaration") {
          for (const d of decl.namedChildren) {
            const dn = d?.childForFieldName("name")?.text;
            if (dn) {
              out.exports.push({
                name: dn, line: n.startPosition.row + 1,
                filePath: file.path, kind: "named",
              });
            }
          }
        }
      }
      const clause = findChildOfType(n, "export_clause");
      if (clause) {
        walk(clause, (c) => {
          if (c.type === "export_specifier") {
            const nm = c.childForFieldName("name")?.text;
            if (nm) {
              out.exports.push({
                name: nm, line: c.startPosition.row + 1,
                filePath: file.path, kind: "named",
              });
            }
          }
        });
      }
      if (n.text.includes("export default")) {
        out.exports.push({
          name: "default", line: n.startPosition.row + 1,
          filePath: file.path, kind: "default",
        });
      }
      return false;
    }

    // CommonJS: module.exports = {...} / module.exports.foo = / exports.foo =
    if (n.type === "assignment_expression") {
      const left = n.childForFieldName("left");
      if (!left) return;
      const leftText = left.text;
      if (!leftText.startsWith("module.exports") && !leftText.startsWith("exports.")) return;

      const right = n.childForFieldName("right");
      if (leftText === "module.exports" && right?.type === "object") {
        for (const pair of right.namedChildren) {
          if (!pair) continue;
          const key = pair.type === "pair"
            ? pair.childForFieldName("key")?.text
            : pair.type === "shorthand_property_identifier" ? pair.text : null;
          if (key) {
            out.exports.push({
              name: key.replace(/['"]/g, ""), line: pair.startPosition.row + 1,
              filePath: file.path, kind: "commonjs",
            });
          }
        }
      } else {
        const name = leftText.split(".").pop();
        if (name && name !== "exports") {
          out.exports.push({
            name, line: n.startPosition.row + 1,
            filePath: file.path, kind: "commonjs",
          });
        }
      }
    }
  });
}
