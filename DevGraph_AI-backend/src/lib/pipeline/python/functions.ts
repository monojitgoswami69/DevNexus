import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, RawParam, SourceFile } from "@/lib/pipeline/types";
import { computeCyclomatic, nearestAncestor, spanOf, walk } from "@/lib/pipeline/ast-engine";
import { CLASS_TYPES, FUNCTION_TYPES, decoratorTexts, pythonDocstring } from "./syntax";
import { pythonImportNames } from "./imports";

// ─── Functions ────────────────────────────────────────────────────────────────

export function collectFunctions(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    if (!FUNCTION_TYPES.has(n.type)) return;
    const name = n.childForFieldName("name")?.text;
    if (!name) return;

    const classNode = nearestAncestor(n, CLASS_TYPES);
    const className = classNode?.childForFieldName("name")?.text ?? null;

    const decorated = n.parent?.type === "decorated_definition" ? n.parent : null;
    const body = n.childForFieldName("body");
    const declaration = decorated ?? n;
    const classDeclaration = classNode?.parent?.type === "decorated_definition" ? classNode.parent : classNode;
    const decorators = decorated ? decoratorTexts(decorated) : [];
    const params = parameterList(n);
    const kind = declaration.parent?.type === "module" ? "module"
      : classDeclaration?.parent?.type === "module" && declaration.parent?.parent?.id === classNode?.id
        ? "method" : "nested";
    const receiver = kind === "method" && !decorators.some((decorator) => /^@staticmethod\b/.test(decorator))
      ? params[0]?.name ?? null : null;

    out.functions.push({
      name,
      signature: buildSignature(n),
      // Span covers decorators too, so line_range matches what a reader sees.
      span: spanOf(decorated ?? n),
      filePath: file.path,
      className,
      isExported: !name.startsWith("_"),
      isAsync: n.text.startsWith("async"),
      docstring: pythonDocstring(body),
      cyclomatic: computeCyclomatic(n),
      callees: calleeNames(body, params, receiver),
      pythonScope: { kind, receiver },
      pythonScopeId: `${n.startPosition.row + 1}:${n.startPosition.column}`,
      decorators,
      params,
    });
  });
}

function buildSignature(n: TSNode): string {
  const name = n.childForFieldName("name")?.text ?? "";
  const params = n.childForFieldName("parameters")?.text ?? "()";
  const returnType = n.childForFieldName("return_type")?.text;
  const isAsync = n.text.startsWith("async");
  const head = `${isAsync ? "async " : ""}def ${name}${params}${returnType ? ` -> ${returnType}` : ""}`;
  return head.replace(/\s+/g, " ").slice(0, 300);
}

function parameterList(n: TSNode): RawParam[] {
  const params = n.childForFieldName("parameters");
  if (!params) return [];
  const out: RawParam[] = [];

  for (const p of params.namedChildren) {
    if (!p) continue;
    switch (p.type) {
      case "identifier":
        out.push({ name: p.text, typeAnnotation: null, defaultExpr: null });
        break;
      case "typed_parameter": {
        const nameNode = p.namedChild(0);
        out.push({
          name: nameNode?.text ?? p.text,
          typeAnnotation: p.childForFieldName("type")?.text ?? null,
          defaultExpr: null,
        });
        break;
      }
      case "default_parameter":
        out.push({
          name: p.childForFieldName("name")?.text ?? p.text,
          typeAnnotation: null,
          defaultExpr: p.childForFieldName("value")?.text ?? null,
        });
        break;
      case "typed_default_parameter":
        out.push({
          name: p.childForFieldName("name")?.text ?? p.text,
          typeAnnotation: p.childForFieldName("type")?.text ?? null,
          defaultExpr: p.childForFieldName("value")?.text ?? null,
        });
        break;
      default:
        // *args / **kwargs
        if (p.text) out.push({ name: p.text, typeAnnotation: null, defaultExpr: null });
    }
  }
  return out;
}

function collectBindingTargets(target: TSNode | null, names: Set<string>): void {
  if (!target) return;
  if (target.type === "identifier") names.add(target.text);
  if (["tuple_pattern", "list_pattern", "pattern_list", "list_splat_pattern", "as_pattern_target"].includes(target.type)) {
    for (const child of target.namedChildren) collectBindingTargets(child, names);
  }
}

function calleeNames(body: TSNode | null, params: RawParam[], receiver: string | null): string[] {
  const names = new Set<string>();
  const rebound = new Set<string>();
  if (!body) return [];

  walk(body, (n) => {
    if (FUNCTION_TYPES.has(n.type) || CLASS_TYPES.has(n.type) || n.type === "decorated_definition") {
      const declaration = n.type === "decorated_definition" ? n.childForFieldName("definition") : n;
      collectBindingTargets(declaration?.childForFieldName("name") ?? null, rebound);
      return false;
    }
    if (n.type === "lambda") return false;
    if (n.type === "assignment" || n.type === "augmented_assignment" || n.type === "for_statement" || n.type === "for_in_clause") {
      collectBindingTargets(n.childForFieldName("left"), rebound);
    }
    if (n.type === "as_pattern") collectBindingTargets(n.childForFieldName("alias"), rebound);
    if (n.type === "named_expression") collectBindingTargets(n.childForFieldName("name"), rebound);
    if (n.type === "import_statement" || n.type === "import_from_statement") {
      // A direct function-body import is represented in pythonBindings and
      // should remain a call candidate for cross-file resolution. Imports in
      // nested suites stay conservative: they may not execute on every path.
      if (n.parent?.id === body.id) return;
      for (const { name, alias } of pythonImportNames(n)) rebound.add(alias ?? name.split(".")[0]!);
    }
    if (n.type !== "call") return;
    const callee = n.childForFieldName("function");
    if (!callee) return;
    if (callee.type === "identifier" || callee.type === "attribute") names.add(callee.text.replace(/\s/g, ""));
  });
  const parameters = new Set(params.map(({ name }) => name.replace(/^\*+/, "")));
  return [...names].filter((name) => {
    const [head] = name.split(".");
    return head && !rebound.has(head) && (!parameters.has(head) || (receiver === head && name.includes(".")));
  });
}
