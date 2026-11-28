import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { literalText, nearestAncestor, spanOf, walk } from "@/lib/pipeline/ast-engine";

// ─── Imports ──────────────────────────────────────────────────────────────────

export function collectImports(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    if (n.type === "import_statement") {
      const sourceNode = n.childForFieldName("source");
      const source = literalText(sourceNode);
      if (!source) return;
      out.imports.push({
        source,
        names: importedNames(n),
        jsBindings: importedBindings(n),
        isExternal: isExternalSpecifier(source),
        isRequire: false,
        span: spanOf(n),
        filePath: file.path,
      });
      return false;
    }

    // require("x") — including `const x = require("x")`
    if (n.type === "call_expression") {
      const fn = n.childForFieldName("function");
      if (fn?.text !== "require") return;
      const args = n.childForFieldName("arguments");
      const first = args?.namedChild(0);
      const source = literalText(first);
      if (!source) return;

      const declarator = nearestAncestor(n, new Set(["variable_declarator"]));
      const nameNode = declarator?.childForFieldName("name");
      const names = nameNode ? destructuredNames(nameNode) : [];

      out.imports.push({
        source,
        names,
        isExternal: isExternalSpecifier(source),
        isRequire: true,
        span: spanOf(n),
        filePath: file.path,
      });
    }
  });
}

function importedNames(importNode: TSNode): string[] {
  const names: string[] = [];
  walk(importNode, (n) => {
    if (n.type === "import_specifier" || n.type === "namespace_import") {
      const alias = n.childForFieldName("alias");
      const name = n.childForFieldName("name");
      const picked = (alias ?? name)?.text
        ?? (n.type === "namespace_import" ? n.namedChildren.find((child) => child?.type === "identifier")?.text : undefined);
      if (picked) names.push(picked);
      return false;
    }
    // `import express from "express"` — default import is a bare identifier
    if (n.type === "import_clause") {
      const ident = n.namedChildren.find((c) => c?.type === "identifier");
      if (ident) names.push(ident.text);
    }
  });
  return names;
}

/** Keeps the local binding and exported symbol distinct for `{ source as local }`. */
function importedBindings(importNode: TSNode): { local: string; imported: string }[] {
  const bindings: { local: string; imported: string }[] = [];
  walk(importNode, (n) => {
    if (n.type === "import_specifier") {
      const name = n.childForFieldName("name")?.text;
      const alias = n.childForFieldName("alias")?.text;
      if (name) bindings.push({ local: alias ?? name, imported: name });
      return false;
    }
    if (n.type === "namespace_import") {
      const alias = n.namedChildren.find((child) => child?.type === "identifier")?.text;
      if (alias) bindings.push({ local: alias, imported: "*" });
      return false;
    }
    if (n.type === "import_clause") {
      const ident = n.namedChildren.find((child) => child?.type === "identifier");
      if (ident) bindings.push({ local: ident.text, imported: "default" });
    }
  });
  return bindings;
}

function destructuredNames(nameNode: TSNode): string[] {
  if (nameNode.type === "identifier") return [nameNode.text];
  const names: string[] = [];
  walk(nameNode, (n) => {
    if (n.type === "shorthand_property_identifier_pattern" || n.type === "property_identifier") {
      names.push(n.text);
    }
  });
  return names;
}

function isExternalSpecifier(source: string): boolean {
  return !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("@/") && !source.startsWith("~");
}
