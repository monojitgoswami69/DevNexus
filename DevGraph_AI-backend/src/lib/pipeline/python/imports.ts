import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { spanOf, walk } from "@/lib/pipeline/ast-engine";

// ─── Imports ──────────────────────────────────────────────────────────────────

export function collectImports(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    // from fastapi import FastAPI, Depends
    if (n.type === "import_from_statement") {
      const moduleNode = n.childForFieldName("module_name");
      const source = moduleNode?.text ?? "";
      const bindings = pythonImportNames(n);
      const scopeId = directFunctionScopeId(n);
      out.imports.push({
        source,
        names: bindings.map(({ name }) => name),
        pythonBindings: n.parent?.type === "module"
          ? bindings.map(({ name, alias }) => ({ local: alias ?? name, member: name }))
          : scopeId
            ? bindings.map(({ name, alias }) => ({ local: alias ?? name, member: name, scopeId }))
          : [],
        isExternal: !source.startsWith("."),
        isRequire: false,
        span: spanOf(n),
        filePath: file.path,
      });
      return false;
    }

    // import foo.bar as baz
    if (n.type === "import_statement") {
      const scopeId = directFunctionScopeId(n);
      for (const { name: source, alias } of pythonImportNames(n)) {
        out.imports.push({
          source, names: [],
          pythonBindings: n.parent?.type === "module"
            ? [{ local: alias ?? source, member: null }]
            : scopeId
              ? [{ local: alias ?? source, member: null, scopeId }]
            : [],
          isExternal: !source.startsWith("."),
          isRequire: false,
          span: spanOf(n),
          filePath: file.path,
        });
      }
      return false;
    }
  });
}

/** Accept only imports directly in a function body; branch-local imports have
 * conditional execution and are intentionally left unresolved. */
function directFunctionScopeId(node: TSNode): string | null {
  const block = node.parent;
  const fn = block?.type === "block" ? block.parent : null;
  if (!fn || !["function_definition", "async_function_definition"].includes(fn.type)) return null;
  return `${fn.startPosition.row + 1}:${fn.startPosition.column}`;
}

export function pythonImportNames(node: TSNode): { name: string; alias: string | null }[] {
  const names = node.childrenForFieldName("name").map((child) => {
    if (child.type === "aliased_import") {
      return {
        name: child.childForFieldName("name")?.text ?? "",
        alias: child.childForFieldName("alias")?.text ?? null,
      };
    }
    return { name: child.text, alias: null };
  });
  if (node.namedChildren.some((child) => child.type === "wildcard_import")) {
    names.push({ name: "*", alias: null });
  }
  return names.filter(({ name }) => name);
}
