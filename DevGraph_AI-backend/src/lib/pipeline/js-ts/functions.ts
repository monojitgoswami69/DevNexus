import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, RawFunction, RawParam, SourceFile } from "@/lib/pipeline/types";
import { computeCyclomatic, nearestAncestor, spanOf, walk } from "@/lib/pipeline/ast-engine";
import { collectCallBindings } from "./call-bindings";
import { CLASS_NODE_TYPES, FUNCTION_NODE_TYPES, buildSignature, decoratorTexts, findChildOfType, functionName, isExportedNode, leadingJsDoc } from "./syntax";

// ─── Functions ────────────────────────────────────────────────────────────────

export function collectFunctions(
  root: TSNode, file: SourceFile, out: FileParseResult, lines: string[],
): void {
  const bindings = collectCallBindings(root);

  walk(root, (n) => {
    if (!FUNCTION_NODE_TYPES.has(n.type)) return;

    const name = functionName(n);
    if (!name) return; // truly anonymous callbacks are not standalone nodes

    const span = spanOf(n);
    const classNode = nearestAncestor(n, CLASS_NODE_TYPES);
    const className = classNode?.childForFieldName("name")?.text ?? null;

    out.functions.push({
      name,
      signature: buildSignature(n, name, lines),
      span,
      filePath: file.path,
      className,
      isExported: isExportedNode(n),
      isAsync: n.text.startsWith("async") || !!findChildOfType(n, "async"),
      docstring: leadingJsDoc(n),
      cyclomatic: computeCyclomatic(n),
      callees: bindings.callees.get(n.startIndex) ?? [],
      decorators: decoratorTexts(n),
      params: parameterList(n),
      jsScope: javascriptScope(n, name),
      js: {
        declaration: n.startIndex,
        calls: bindings.calls.get(n.startIndex) ?? [],
        exportedNames: bindings.exports.get(n.startIndex) ?? [],
      },
    });
  });
}

function javascriptScope(n: TSNode, name: string): NonNullable<RawFunction["jsScope"]> {
  const ancestors: TSNode[] = [];
  let current = n.parent;
  while (current) {
    if (FUNCTION_NODE_TYPES.has(current.type)) ancestors.push(current);
    current = current.parent;
  }
  ancestors.reverse();
  const parentPath = ancestors.map((ancestor) => scopeToken(ancestor));
  return {
    parentPath,
    path: [...parentPath, scopeToken(n, name)],
    isMethod: n.type === "method_definition",
  };
}

function scopeToken(n: TSNode, name?: string): string {
  const tokenName = name ?? functionName(n) ?? "<anonymous>";
  return `${tokenName}@${n.startPosition.row}:${n.startPosition.column}`;
}

function parameterList(n: TSNode): RawParam[] {
  const params = n.childForFieldName("parameters");
  if (!params) return [];
  const out: RawParam[] = [];
  for (const p of params.namedChildren) {
    if (!p) continue;
    if (p.type === "required_parameter" || p.type === "optional_parameter") {
      const pn = p.childForFieldName("pattern")?.text;
      if (pn) {
        out.push({
          name: pn,
          typeAnnotation: p.childForFieldName("type")?.text.replace(/^:\s*/, "") ?? null,
          defaultExpr: p.childForFieldName("value")?.text ?? null,
        });
      }
    } else if (p.type === "identifier") {
      out.push({ name: p.text, typeAnnotation: null, defaultExpr: null });
    } else if (p.type === "assignment_pattern") {
      out.push({
        name: p.childForFieldName("left")?.text ?? p.text,
        typeAnnotation: null,
        defaultExpr: p.childForFieldName("right")?.text ?? null,
      });
    } else if (p.type === "object_pattern" || p.type === "array_pattern") {
      out.push({ name: p.text.replace(/\s+/g, " "), typeAnnotation: null, defaultExpr: null });
    }
  }
  return out;
}
