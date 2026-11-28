import type { Node as TSNode } from "web-tree-sitter";
import { nearestAncestor } from "@/lib/pipeline/ast-engine";

export const FUNCTION_NODE_TYPES = new Set([
  "function_declaration", "function_expression", "arrow_function",
  "generator_function_declaration", "generator_function", "method_definition",
  "function_signature",
]);

export const CLASS_NODE_TYPES = new Set(["class_declaration", "class", "abstract_class_declaration"]);

export function findChildOfType(node: TSNode, type: string): TSNode | null {
  for (const c of node.namedChildren) if (c?.type === type) return c;
  return null;
}

/**
 * Resolves a name for every function form we treat as a node:
 *   function foo() {}                  -> foo
 *   const foo = () => {}               -> foo
 *   class X { foo() {} }               -> foo
 *   { foo: function () {} }            -> foo
 *   export default function () {}      -> default
 */
export function functionName(n: TSNode): string | null {
  const own = n.childForFieldName("name");
  if (own) return own.text;

  const parent = n.parent;
  if (!parent) return null;

  if (parent.type === "variable_declarator") {
    return parent.childForFieldName("name")?.text ?? null;
  }
  if (parent.type === "pair") {
    return parent.childForFieldName("key")?.text.replace(/['"]/g, "") ?? null;
  }
  if (parent.type === "assignment_expression") {
    const left = parent.childForFieldName("left")?.text;
    // `module.exports.foo = () => {}` -> foo
    return left ? left.split(".").pop() ?? left : null;
  }
  if (parent.type === "export_statement") return "default";

  return null;
}

/**
 * Signature is the real source text of the declaration head, not synthesised.
 * Anonymous forms (arrow functions, function expressions) carry no name in
 * their own text, so the binding name is prefixed to keep signatures unique
 * and readable — e.g. `const listOrders = async (req, res) =>` becomes
 * "listOrders = async (req, res) =>".
 */
export function buildSignature(n: TSNode, name: string, lines: string[]): string {
  const body = n.childForFieldName("body");
  const headEnd = body ? body.startIndex : n.endIndex;
  const startRow = n.startPosition.row;
  const startCol = n.startPosition.column;

  const headText = n.text.slice(0, Math.max(0, headEnd - n.startIndex)).trim();
  let oneLine = headText.replace(/\s+/g, " ").replace(/\s*\{$/, "").trim();

  // Anonymous head text — attach the binding name so the signature identifies it.
  if (oneLine && !oneLine.includes(name)) oneLine = `${name} = ${oneLine}`;

  if (oneLine.length > 0 && oneLine.length <= 300) return oneLine;

  const fallback = (lines[startRow] ?? "").slice(startCol).trim();
  return fallback || name;
}

// ─── Shared small helpers ─────────────────────────────────────────────────────

export function isExportedNode(n: TSNode): boolean {
  let cur: TSNode | null = n;
  for (let depth = 0; cur && depth < 4; depth++) {
    if (cur.type === "export_statement") return true;
    cur = cur.parent;
  }
  return false;
}

export function decoratorTexts(n: TSNode): string[] {
  const decorators: string[] = [];
  let sibling = n.previousNamedSibling;
  while (sibling?.type === "decorator") {
    decorators.unshift(sibling.text);
    sibling = sibling.previousNamedSibling;
  }
  // TS puts decorators inside the class/method node itself.
  for (const c of n.namedChildren) {
    if (c?.type === "decorator") decorators.push(c.text);
  }
  return decorators;
}

/** Extracts a preceding `/** ... *␍/` block comment, if there is one. */
export function leadingJsDoc(n: TSNode): string | null {
  const prev = n.previousNamedSibling ?? n.parent?.previousNamedSibling;
  if (prev?.type !== "comment") return null;
  const text = prev.text;
  if (!text.startsWith("/**")) return null;
  return text
    .replace(/^\/\*\*/, "").replace(/\*\/$/, "")
    .split("\n").map((l) => l.replace(/^\s*\*\s?/, "").trim())
    .filter(Boolean).join(" ").trim() || null;
}

export function enclosingFunctionName(n: TSNode): string | null {
  const fn = nearestAncestor(n, FUNCTION_NODE_TYPES);
  if (!fn) return null;
  return functionName(fn);
}
