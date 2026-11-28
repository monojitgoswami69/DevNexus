import type { FileParseResult, RawType, SourceFile } from "@/lib/pipeline/types";
import type { Node as TSNode } from "web-tree-sitter";
import { computeCyclomatic, spanOf, walk } from "@/lib/pipeline/ast-engine";
import { FUNCTION_NODE_TYPES, buildSignature, findChildOfType, functionName, isExportedNode } from "./syntax";

const TYPE_NODE_KINDS: Record<string, RawType["kind"]> = {
  interface_declaration: "interface",
  type_alias_declaration: "type",
  enum_declaration: "enum",
};

/** PascalCase — the JS/TS naming convention for components. */
const PASCAL_CASE = /^[A-Z][A-Za-z0-9_]*$/;

// ─── Types (interfaces, type aliases, enums) ──────────────────────────────────

export function collectTypes(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    const kind = TYPE_NODE_KINDS[n.type];
    if (!kind) return;
    const nameNode = n.childForFieldName("name");
    if (!nameNode) return;

    let extendsName: string | null = null;
    const heritage = findChildOfType(n, "extends_type_clause");
    if (heritage) {
      for (const child of heritage.namedChildren) {
        if (child && (child.type === "type_identifier" || child.type === "identifier" || child.type === "nested_type_identifier")) {
          extendsName = child.text;
          break;
        }
      }
    }

    out.types.push({
      name: nameNode.text,
      kind,
      span: spanOf(n),
      filePath: file.path,
      exported: isExportedNode(n),
      extendsName,
    });
    return false;
  });
}

// ─── Components (JSX-returning functions in .tsx/.jsx files) ─────────────────

/**
 * A component is a PascalCase-named function in a .tsx/.jsx file whose body
 * contains JSX. Components REPLACE their Function nodes in Stage 2 — they are
 * the same declaration, modeled at the right level. PascalCase JSX element
 * names referenced in the body become RENDERS edge candidates.
 */
export function collectComponents(root: TSNode, file: SourceFile, out: FileParseResult, lines: string[]): void {
  const lower = file.path.toLowerCase();
  if (!lower.endsWith(".tsx") && !lower.endsWith(".jsx")) return;

  walk(root, (n) => {
    if (!FUNCTION_NODE_TYPES.has(n.type)) return;
    const name = functionName(n);
    if (!name || !PASCAL_CASE.test(name)) return;

    const body = n.childForFieldName("body");
    if (!body) return;

    let hasJsx = false;
    const referenced = new Set<string>();
    walk(body, (m) => {
      if (m.type === "jsx_element" || m.type === "jsx_fragment" || m.type === "jsx_self_closing_element") {
        hasJsx = true;
      }
      if (m.type === "jsx_opening_element" || m.type === "jsx_self_closing_element") {
        const tag = m.childForFieldName("name");
        if (tag && PASCAL_CASE.test(tag.text)) referenced.add(tag.text);
        return false; // do not descend into attributes
      }
    });
    if (!hasJsx) return;

    out.components.push({
      name,
      span: spanOf(n),
      filePath: file.path,
      exported: isExportedNode(n),
      referencedComponents: [...referenced],
      signature: buildSignature(n, name, lines),
      complexity: computeCyclomatic(n),
    });
    return false; // a nested component is its own entity
  });
}
