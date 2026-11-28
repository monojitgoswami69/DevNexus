import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { literalText, spanOf, walk } from "@/lib/pipeline/ast-engine";
import { FUNCTION_NODE_TYPES, functionName } from "./syntax";

/** HTTP verbs Express exposes as router methods. */
const EXPRESS_METHODS = new Set([
  "get", "post", "put", "delete", "patch", "head", "options", "trace", "connect", "all",
]);

/** Next.js App Router route handler export names. */
const NEXTJS_HTTP_METHODS = new Set(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]);

/** Method names on an app/router that mount middleware rather than a route. */
const MIDDLEWARE_METHODS = new Set(["use"]);

// ─── Express route registration ──────────────────────────────────────────────

/**
 * Matches `<receiver>.<verb>(<path>, ...handlers)` where verb is an HTTP method.
 * The receiver is recorded so Stage 2 can confirm it is an Express app/router
 * rather than an unrelated object that happens to have a `.get` method.
 */
export function collectRoutes(root: TSNode, file: SourceFile, out: FileParseResult): void {
  const expressBindings = new Set<string>();
  const routerFactoryBindings = new Set<string>();
  const appBindings = new Set<string>();
  const routerBindings = new Set<string>();

  // Establish receiver evidence from `express` imports/requires and values
  // constructed by those factories. A method name and URL-looking string on
  // their own are not enough to identify an Express route.
  walk(root, (n) => {
    if (n.type === "import_statement" && literalText(n.childForFieldName("source")) === "express") {
      const clause = n.namedChildren.find(child => child?.type === "import_clause");
      for (const part of clause?.namedChildren ?? []) {
        if (part?.type === "identifier") expressBindings.add(part.text); // default import
        else if (part?.type === "namespace_import") {
          const local = part.namedChildren.find(child => child?.type === "identifier")?.text;
          if (local) expressBindings.add(local);
        } else if (part?.type === "named_imports") {
          for (const specifier of part.namedChildren) {
            if (specifier?.type !== "import_specifier") continue;
            if (specifier.childForFieldName("name")?.text === "Router") {
              const local = specifier.childForFieldName("alias")?.text ?? "Router";
              routerFactoryBindings.add(local);
            }
          }
        }
      }
    }
  });

  const isExpressRequire = (node: TSNode | null | undefined): boolean => {
    if (node?.type !== "call_expression" || node.childForFieldName("function")?.text !== "require") return false;
    return literalText(node.childForFieldName("arguments")?.namedChild(0)) === "express";
  };
  const isExpressModule = (node: TSNode | null | undefined): boolean =>
    Boolean(node && (node.type === "identifier" && expressBindings.has(node.text) || isExpressRequire(node)));
  const memberParts = (node: TSNode | null | undefined) => node?.type === "member_expression"
    ? { object: node.childForFieldName("object"), property: node.childForFieldName("property")?.text }
    : null;

  // Gather CommonJS bindings and app/router instances. This handles both
  // `const express = require("express")` and destructured Router imports.
  walk(root, (n) => {
    if (n.type !== "variable_declarator") return;
    const name = n.childForFieldName("name");
    const value = n.childForFieldName("value");
    if (!name || !value) return;

    if (name.type === "identifier") {
      if (isExpressRequire(value)) {
        expressBindings.add(name.text);
        return;
      }
      const member = memberParts(value);
      if (member?.property === "Router" && (isExpressModule(member.object) || isExpressRequire(member.object))) {
        routerFactoryBindings.add(name.text);
        return;
      }
      if (value.type !== "call_expression") return;
      const callee = value.childForFieldName("function");
      if (callee?.type === "identifier" && expressBindings.has(callee.text)) appBindings.add(name.text);
      else if (callee?.type === "identifier" && routerFactoryBindings.has(callee.text)) routerBindings.add(name.text);
      else {
        const factory = memberParts(callee);
        if (factory?.property === "Router" && isExpressModule(factory.object)) routerBindings.add(name.text);
        else if (isExpressRequire(callee)) appBindings.add(name.text);
        else if (factory?.property === "Router" && isExpressRequire(factory.object)) routerBindings.add(name.text);
      }
      return;
    }

    if (name.type === "object_pattern" && isExpressRequire(value)) {
      for (const property of name.namedChildren) {
        if (property?.type !== "pair_pattern" && property?.type !== "shorthand_property_identifier_pattern") continue;
        const imported = property.type === "pair_pattern"
          ? property.childForFieldName("key")?.text
          : property.text;
        const local = property.type === "pair_pattern"
          ? property.childForFieldName("value")?.text
          : property.text;
        if (imported === "Router" && local) routerFactoryBindings.add(local);
      }
    }
  });

  function verifiedRouteReceiver(node: TSNode | null | undefined): { path: string; receiver: string } | null {
    if (!node) return null;
    if (node.type === "identifier") {
      return appBindings.has(node.text) || routerBindings.has(node.text) ? { path: "", receiver: node.text } : null;
    }
    if (node.type !== "call_expression") return null;
    const callee = node.childForFieldName("function");
    if (callee?.type !== "member_expression") return null;
    const method = callee.childForFieldName("property")?.text?.toLowerCase();
    const receiver = callee.childForFieldName("object");
    if (method === "route") {
      const base = verifiedRouteReceiver(receiver);
      const routePath = literalText(node.childForFieldName("arguments")?.namedChild(0));
      return base && routePath?.startsWith("/") ? { ...base, path: routePath } : null;
    }
    // Permit chained verbs after `.route(path)`, carrying the path through
    // the chain, but do not treat arbitrary calls as Express receivers.
    if (method && EXPRESS_METHODS.has(method)) return verifiedRouteReceiver(receiver);
    return null;
  }

  walk(root, (n) => {
    if (n.type !== "call_expression") return;

    const callee = n.childForFieldName("function");
    if (callee?.type !== "member_expression") return;

    const method = callee.childForFieldName("property")?.text?.toLowerCase();
    const receiverNode = callee.childForFieldName("object");
    if (!method || !receiverNode) return;

    const isRoute = EXPRESS_METHODS.has(method);
    const isMiddleware = MIDDLEWARE_METHODS.has(method);
    if (!isRoute && !isMiddleware) return;

    // Ignore unrelated `.get()` / `.post()` calls (including HTTP test
    // clients), and accept method chains only when their root is verified.
    const receiverEvidence = verifiedRouteReceiver(receiverNode);
    if (!receiverEvidence) return;

    const args = n.childForFieldName("arguments");
    if (!args) return;
    const chainedRoute = Boolean(receiverEvidence.path);
    if (args.namedChildCount < (chainedRoute ? 1 : 2)) return;
    const routePath = chainedRoute ? receiverEvidence.path : literalText(args.namedChild(0));

    // `app.use(express.json())` has no string path — a middleware chain, not a route.
    if (!routePath || !routePath.startsWith("/")) return;
    if (isMiddleware) return; // mounted middleware; not an endpoint itself

    const handlerNames: string[] = [];
    let hasInlineHandler = false;
    for (let i = chainedRoute ? 0 : 1; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i);
      if (!arg) continue;
      if (arg.type === "identifier") handlerNames.push(arg.text);
      else if (arg.type === "member_expression") handlerNames.push(arg.text);
      else if (arg.type === "arrow_function" || arg.type === "function_expression") hasInlineHandler = true;
      else if (arg.type === "call_expression") {
        // e.g. `asyncWrap(handler)` — record the inner identifier when present
        const innerArgs = arg.childForFieldName("arguments");
        const inner = innerArgs?.namedChild(0);
        if (inner?.type === "identifier" || inner?.type === "member_expression") {
          handlerNames.push(inner.text);
        } else {
          // A factory such as `withBody(service.create.bind(service))` or
          // `format('./users')` still supplies the route's terminal handler,
          // even though there is no named function to resolve statically.
          hasInlineHandler = true;
        }
      }
    }

    out.routes.push({
      receiver: receiverEvidence.receiver,
      method: method === "all" ? "ANY" : method.toUpperCase(),
      routePath,
      handlerNames,
      hasInlineHandler,
      decoratedFunctionName: null,
      span: spanOf(n),
      filePath: file.path,
    });
  });
}

// ─── Next.js App Router / Pages Router route handlers ────────────────────────

/**
 * Detects Next.js App Router route handlers (export async function GET/POST/...)
 * and Pages Router API routes (export default function handler).
 *
 * The route path is derived from the file path, not from code:
 *   app/api/users/route.ts       -> /api/users
 *   app/api/users/[id]/route.ts  -> /api/users/:id
 *   pages/api/users.ts           -> /api/users
 *   pages/api/users/[id].ts      -> /api/users/:id
 */
export function collectNextJsRouteHandlers(root: TSNode, file: SourceFile, out: FileParseResult): void {
  const parts = file.path.split("/");
  const appIdx = parts.indexOf("app");
  const pagesIdx = parts.indexOf("pages");
  const fileName = parts.at(-1) ?? "";
  const stem = fileName.replace(/\.(ts|tsx|js|jsx)$/, "");
  const isAppRoute = appIdx >= 0 && stem === "route";
  const isPagesApiRoute = pagesIdx >= 0 && parts[pagesIdx + 1] === "api";
  if (!isAppRoute && !isPagesApiRoute) return;
  const segments = isAppRoute ? parts.slice(appIdx + 1, -1) : [...parts.slice(pagesIdx + 1, -1), stem];
  if (isAppRoute && segments.some(segment => segment.startsWith("_"))) return;
  const routePath = deriveNextJsPath(segments, !isAppRoute);

  function add(exported: string, handler: string | null, evidence: TSNode, source?: string) {
    if (isAppRoute ? !NEXTJS_HTTP_METHODS.has(exported) : exported !== "default") return;
    out.routes.push({
      receiver: "nextjs",
      method: isAppRoute ? exported : "UNSPECIFIED",
      routePath,
      handlerNames: handler ? [handler] : [],
      ...(source ? { handlerSource: source } : {}),
      hasInlineHandler: false,
      decoratedFunctionName: isAppRoute ? handler : null,
      span: spanOf(evidence),
      filePath: file.path,
    });
  }

  for (const statement of root.namedChildren) {
    if (statement?.type !== "export_statement" || statement.children.some(child => child.type === "type")) continue;
    const declaration = statement.childForFieldName("declaration");
    const value = statement.childForFieldName("value");
    if (statement.children.some(child => child.type === "default")) {
      const handler = declaration ?? value;
      const name = handler?.type === "identifier" ? handler.text : handler && functionName(handler);
      add("default", name || null, handler ?? statement);
      continue;
    }
    if (declaration && FUNCTION_NODE_TYPES.has(declaration.type) && declaration.type !== "function_signature") {
      const name = functionName(declaration);
      if (name) add(name, name, declaration);
    } else if (declaration?.type === "lexical_declaration" || declaration?.type === "variable_declaration") {
      for (const binding of declaration.namedChildren) {
        const name = binding?.childForFieldName("name");
        const initializer = binding?.childForFieldName("value");
        if (name?.type !== "identifier" || !initializer) continue;
        const handler = initializer.type === "identifier" ? initializer.text
          : FUNCTION_NODE_TYPES.has(initializer.type) ? name.text : null;
        add(name.text, handler, initializer);
      }
    }
    const clause = statement.namedChildren.find(child => child?.type === "export_clause");
    const source = literalText(statement.childForFieldName("source")) ?? undefined;
    for (const specifier of clause?.namedChildren ?? []) {
      if (specifier?.type !== "export_specifier" || specifier.children.some(child => child.type === "type")) continue;
      const name = specifier.childForFieldName("name");
      if (name) add(specifier.childForFieldName("alias")?.text ?? name.text, name.text, specifier, source);
    }
  }
}

/**
 * Converts Next.js file-path segments into a route path.
 *   ["api", "users", "[id]"]          -> "/api/users/:id"
 *   ["api", "users", "[...slug]"]     -> "/api/users/:slug*"
 *   ["api", "users", "[[...slug]]"]  -> "/api/users/:slug*"
 *   []                                 -> "/"
 */
function deriveNextJsPath(segments: string[], pagesRouter = false): string {
  if (!segments.length || (segments.length === 1 && segments[0] === "")) return "/";

  const parts = segments.map((seg) => {
    // Route groups organize App Router segments without contributing to the URL.
    // A root-level group can therefore leave no segments at all (the `/` route).
    if (!pagesRouter && (/^\([^/]+\)$/.test(seg) || seg.startsWith("@"))) return "";

    // [[...slug]] -> :slug* (optional catch-all)
    const optionalCatch = seg.match(/^\[\[\.\.\.(\w+)\]\]$/);
    if (optionalCatch) return `:${optionalCatch[1]}*`;

    // [...slug] -> :slug* (catch-all)
    const catchAll = seg.match(/^\[\.\.\.(\w+)\]$/);
    if (catchAll) return `:${catchAll[1]}*`;

    // [id] -> :id (dynamic segment)
    const dynamic = seg.match(/^\[(\w+)\]$/);
    if (dynamic) return `:${dynamic[1]}`;

    return seg;
  });

  const urlParts = parts.filter(Boolean);

  // "index" as the last segment means the directory's root path.
  if (pagesRouter && urlParts[urlParts.length - 1] === "index") urlParts.pop();

  return "/" + urlParts.join("/");
}
