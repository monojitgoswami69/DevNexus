import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, RawField, SourceFile } from "@/lib/pipeline/types";
import { spanOf, walk } from "@/lib/pipeline/ast-engine";
import { CLASS_NODE_TYPES, decoratorTexts, findChildOfType, isExportedNode, leadingJsDoc } from "./syntax";

// ─── Classes ──────────────────────────────────────────────────────────────────

export function collectClasses(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    if (!CLASS_NODE_TYPES.has(n.type)) return;
    const nameNode = n.childForFieldName("name");
    if (!nameNode) return;

    const heritage = n.childForFieldName("heritage") ?? findChildOfType(n, "class_heritage");
    const bases = heritage ? heritageNames(heritage) : [];

    const methodNames: string[] = [];
    const fields: RawField[] = [];
    const body = n.childForFieldName("body");
    if (body) {
      for (const member of body.namedChildren) {
        if (!member) continue;
        if (member.type === "method_definition") {
          const mn = member.childForFieldName("name")?.text;
          if (mn) methodNames.push(mn);
        } else if (member.type === "public_field_definition" || member.type === "field_definition") {
          const fn = member.childForFieldName("name")?.text;
          if (fn) {
            fields.push({
              name: fn,
              typeAnnotation: member.childForFieldName("type")?.text.replace(/^:\s*/, "") ?? null,
              defaultExpr: member.childForFieldName("value")?.text ?? null,
              line: member.startPosition.row + 1,
            });
          }
        }
      }
    }

    out.classes.push({
      name: nameNode.text,
      span: spanOf(n),
      filePath: file.path,
      extends: bases[0] ?? null,
      bases,
      tableKeyword: false,
      isExported: isExportedNode(n),
      decorators: decoratorTexts(n),
      methodNames,
      fields,
      docstring: leadingJsDoc(n),
    });
  });
}

function heritageNames(heritage: TSNode): string[] {
  const names: string[] = [];
  walk(heritage, (n) => {
    if (n.type === "identifier" || n.type === "member_expression") {
      names.push(n.text);
      return false;
    }
  });
  return names;
}
