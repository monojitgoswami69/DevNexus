import type { Node as TSNode } from "web-tree-sitter";
import { literalText, nearestAncestor } from "@/lib/pipeline/ast-engine";

export const FUNCTION_TYPES = new Set(["function_definition"]);

export const CLASS_TYPES = new Set(["class_definition"]);

export function isPropertyDecorator(decorator: string): boolean {
  return /^@(?:[\w.]+\.)?(?:property|cached_property)\b/.test(decorator);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function decoratorTexts(decorated: TSNode): string[] {
  const out: string[] = [];
  for (const c of decorated.namedChildren) {
    if (c?.type === "decorator") out.push(c.text.trim());
  }
  return out;
}

/** First string-literal statement in a body is the docstring. */
export function pythonDocstring(body: TSNode | null | undefined): string | null {
  if (!body) return null;
  const first = body.namedChild(0);
  if (first?.type !== "expression_statement") return null;
  const str = first.namedChild(0);
  if (!str || (str.type !== "string" && str.type !== "concatenated_string")) return null;

  // Strip triple quotes first (literalText only removes one quote layer).
  const raw = str.text.trim();
  const tripleMatch = raw.match(/^[a-zA-Z]{0,2}("""|''')([\s\S]*?)\1$/);
  const inner = tripleMatch?.[2] ?? literalText(str) ?? raw;
  return inner.replace(/\s+/g, " ").trim() || null;
}

export function enclosingFunctionName(n: TSNode): string | null {
  const fn = nearestAncestor(n, FUNCTION_TYPES);
  return fn?.childForFieldName("name")?.text ?? null;
}
