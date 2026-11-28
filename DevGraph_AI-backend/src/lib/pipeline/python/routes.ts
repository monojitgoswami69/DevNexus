import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { literalText, spanOf, walk } from "@/lib/pipeline/ast-engine";


const HTTP_VERBS = new Set(["get", "post", "put", "delete", "patch", "head", "options"]);
const FASTAPI_API_ROUTE = "api_route";

const FLASK_ROUTE_DECORATOR = "route";

// ─── FastAPI route decorators ────────────────────────────────────────────────

/**
 * Matches `@<receiver>.<verb>("/path")` decorators on a function definition.
 * The decorated function is the handler by definition, which gives us a real
 * APIEndpoint -> Function HANDLES edge with no guessing.
 */
export function collectRoutes(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    if (n.type !== "decorated_definition") return;

    const definition = n.childForFieldName("definition");
    if (definition?.type !== "function_definition") return;
    const fnName = definition.childForFieldName("name")?.text;
    if (!fnName) return;

    for (const child of n.namedChildren) {
      if (child?.type !== "decorator") continue;

      const call = child.namedChild(0);
      if (call?.type !== "call") continue;
      const fnRef = call.childForFieldName("function");
      if (fnRef?.type !== "attribute") continue;

      const attr = fnRef.childForFieldName("attribute")?.text?.toLowerCase();
      const receiver = fnRef.childForFieldName("object")?.text;
      if (!attr || !receiver) continue;

      const args = call.childForFieldName("arguments");

      // FastAPI style: @app.get("/path") — the attribute IS the HTTP verb.
      if (HTTP_VERBS.has(attr)) {
        const routePath = literalText(args?.namedChild(0));
        if (!routePath || !routePath.startsWith("/")) continue;

        out.routes.push({
          receiver,
          method: attr.toUpperCase(),
          routePath,
          handlerNames: [fnName],
          hasInlineHandler: false,
          decoratedFunctionName: fnName,
          span: spanOf(n),
          filePath: file.path,
        });
        continue;
      }

      // FastAPI defaults to GET when methods is omitted or explicitly None.
      if (attr === FASTAPI_API_ROUTE) {
        const routePath = literalText(args?.namedChild(0));
        if (!routePath || !routePath.startsWith("/")) continue;

        for (const method of extractFastApiMethods(args)) {
          out.routes.push({
            receiver,
            method,
            routePath,
            handlerNames: [fnName],
            hasInlineHandler: false,
            decoratedFunctionName: fnName,
            span: spanOf(n),
            filePath: file.path,
          });
        }
        continue;
      }

      // Flask style: @app.route("/path", methods=["GET", "POST"])
      if (attr === FLASK_ROUTE_DECORATOR) {
        const rawPath = literalText(args?.namedChild(0));
        if (!rawPath || !rawPath.startsWith("/")) continue;
        const routePath = normaliseFlaskPath(rawPath);

        // Extract methods from the methods= keyword argument, default to GET.
        const methods = extractFlaskMethods(args);

        for (const method of methods) {
          out.routes.push({
            receiver,
            method,
            routePath,
            handlerNames: [fnName],
            hasInlineHandler: false,
            decoratedFunctionName: fnName,
            span: spanOf(n),
            filePath: file.path,
          });
        }
      }
    }
  });
}

function extractFastApiMethods(args: TSNode | null): string[] {
  for (const arg of args?.namedChildren ?? []) {
    if (arg?.type !== "keyword_argument" || arg.childForFieldName("name")?.text !== "methods") continue;
    const value = arg.childForFieldName("value");
    if (value?.type === "none") return ["GET"];
    if (!value || (value.type !== "list" && value.type !== "tuple")) return ["UNSPECIFIED"];
    const methods = new Set<string>();
    for (const item of value.namedChildren) {
      const method = literalText(item)?.toLowerCase();
      if (method && HTTP_VERBS.has(method)) methods.add(method.toUpperCase());
    }
    return [...methods];
  }
  return args?.namedChildren.some(arg => arg?.type === "dictionary_splat") ? ["UNSPECIFIED"] : ["GET"];
}

/** Extracts HTTP methods from a Flask @app.route(methods=[...]) argument list. */
function extractFlaskMethods(args: TSNode | null): string[] {
  if (!args) return ["GET"];

  for (const arg of args.namedChildren) {
    if (!arg || arg.type !== "keyword_argument") continue;
    const key = arg.childForFieldName("name")?.text;
    if (key !== "methods") continue;

    const value = arg.childForFieldName("value");
    if (!value || (value.type !== "list" && value.type !== "tuple")) return ["UNSPECIFIED"];

    const methods: string[] = [];
    for (const item of value.namedChildren) {
      if (!item) continue;
      const text = literalText(item)?.toUpperCase();
      if (text && HTTP_VERBS.has(text.toLowerCase())) {
        methods.push(text);
      }
    }
    return methods.length ? methods : ["UNSPECIFIED"];
  }
  return ["GET"];
}

/** Converts Flask/Django path syntax to Express-style: <int:user_id> -> :user_id */
export function normaliseFlaskPath(path: string): string {
  return path
    .replace(/<\w+:(\w+)>/g, ":$1")
    .replace(/<(\w+)>/g, ":$1");
}
