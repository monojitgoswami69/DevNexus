import type { Node as TSNode } from "web-tree-sitter";
import type { DjangoViewReference, FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { literalText, nearestAncestor, spanOf, walk } from "@/lib/pipeline/ast-engine";
import { normaliseFlaskPath } from "./routes";
import { pythonImportNames } from "./imports";
import { decoratorTexts, isPropertyDecorator } from "./syntax";

const LEXICAL_SCOPES = new Set(["module", "function_definition", "class_definition", "lambda"]);
const ROUTE_FACTORIES = new Set(["django.urls.path", "django.urls.re_path", "django.urls.conf.path", "django.urls.conf.re_path"]);
const DJANGO_VIEW_DECORATORS = new Set([
  "django.contrib.auth.decorators.login_required",
  "django.contrib.auth.decorators.permission_required",
  "django.contrib.auth.decorators.user_passes_test",
  "django.utils.decorators.decorator_from_middleware",
  "django.views.decorators.cache.cache_page",
]);
const DIRECT_VIEW_DECORATORS = new Set([
  "django.contrib.auth.decorators.login_required",
  "django.views.decorators.cache.never_cache",
  "django.views.decorators.csrf.csrf_exempt",
]);
const INCLUDES = new Set(["django.urls.include", "django.urls.conf.include"]);

function scopeId(node: TSNode): string {
  return `${node.startPosition.row + 1}:${node.startPosition.column}`;
}

function referenceName(node: TSNode | null | undefined): string | null {
  if (node?.type === "identifier") return node.text;
  if (node?.type !== "attribute") return null;
  const object = referenceName(node.childForFieldName("object"));
  const property = node.childForFieldName("attribute")?.text;
  return object && property ? `${object}.${property}` : null;
}

function argument(call: TSNode, name: string, index: number): TSNode | undefined {
  const args = call.childForFieldName("arguments")?.namedChildren.filter(arg => arg.type !== "comment") ?? [];
  const keyword = args.find(arg => arg.type === "keyword_argument" && arg.childForFieldName("name")?.text === name);
  if (keyword) return keyword.childForFieldName("value") ?? undefined;
  const positional = args.filter(arg => arg.type !== "keyword_argument");
  if (positional.slice(0, index + 1).some(arg => arg.type === "list_splat" || arg.type === "dictionary_splat")) return undefined;
  return positional[index];
}

function parameterName(node: TSNode): string | null {
  return node.type === "identifier" ? node.text
    : node.childForFieldName("name")?.text ?? node.namedChild(0)?.text ?? null;
}

/** Recognize only factory calls bound to Django imports. Keep exact local function identities. */
export function collectDjangoUrlPatterns(root: TSNode, file: SourceFile, out: FileParseResult): void {
  type Binding = { kind: "function" | "class" | "assignment"; node: TSNode } | null;
  const bindings = new Map<number, Map<string, Binding>>();
  const receivers = new Map<number, string>();
  const imports = new Map<string, Map<string, { qualified: string; line: number } | null>>();
  const routeCalls: TSNode[] = [];
  const canRegisterRoutes = out.imports.some(imp => imp.source === "django" || imp.source.startsWith("django.urls"));

  for (const imp of out.imports) {
    for (const { local, scopeId: owner = "module", member } of imp.pythonBindings ?? []) {
      const scopeImports = imports.get(owner) ?? new Map();
      const qualified = member ? `${imp.source}.${member}` : imp.source;
      scopeImports.set(local, scopeImports.has(local) ? null : { qualified, line: imp.span.end });
      imports.set(owner, scopeImports);
    }
  }

  function scopeOf(node: TSNode): TSNode {
    return nearestAncestor(node, LEXICAL_SCOPES) ?? root;
  }

  function outerScope(scope: TSNode): TSNode | null {
    if (scope.id === root.id) return null;
    let outer = scopeOf(scope);
    // Methods and nested functions skip the containing class namespace.
    while (outer.type === "class_definition") outer = scopeOf(outer);
    return outer;
  }

  function bind(scope: TSNode, name: string, binding: Binding) {
    const scopeBindings = bindings.get(scope.id) ?? new Map<string, Binding>();
    if (scopeBindings.has(name) && receivers.get(scope.id) === name) receivers.delete(scope.id);
    scopeBindings.set(name, scopeBindings.has(name) ? null : binding);
    bindings.set(scope.id, scopeBindings);
  }

  function bindTarget(scope: TSNode, node: TSNode | null) {
    if (!node) return;
    if (node.type === "identifier") bind(scope, node.text, null);
    if (["tuple_pattern", "list_pattern", "pattern_list", "list_splat_pattern", "as_pattern_target"].includes(node.type)) {
      for (const child of node.namedChildren) bindTarget(scope, child);
    }
  }

  walk(root, node => {
    if (node.type === "function_definition" || node.type === "class_definition") {
      const scope = scopeOf(node);
      const name = node.childForFieldName("name")?.text;
      const declaration = node.parent?.type === "decorated_definition" ? node.parent : node;
      const owner = scope.id === root.id ? root : scope.childForFieldName("body");
      const kind = node.type === "function_definition" ? "function" : "class";
      if (name) bind(scope, name, declaration.parent?.id === owner?.id ? { kind, node } : null);
    }
    if (node.type === "function_definition" || node.type === "lambda") {
      const parameters = node.childForFieldName("parameters")?.namedChildren ?? [];
      const first = parameters[0];
      const receiver = first && parameterName(first);
      if (receiver) receivers.set(node.id, receiver);
      for (const parameter of parameters) {
        const name = parameterName(parameter);
        if (name) bind(node, name, null);
      }
    }
    if (node.type === "import_statement" || node.type === "import_from_statement") {
      const scope = scopeOf(node);
      const owner = scope.id === root.id ? root : scope.childForFieldName("body");
      if (node.parent?.id !== owner?.id || scope.type === "class_definition") {
        for (const { name, alias } of pythonImportNames(node)) bind(scope, alias ?? name.split(".")[0]!, null);
      }
    }
    if (node.type === "assignment") {
      const scope = scopeOf(node);
      const owner = scope.id === root.id ? root : scope.childForFieldName("body");
      const left = node.childForFieldName("left");
      const value = node.childForFieldName("right");
      if (left?.type === "identifier" && value && node.parent?.type === "expression_statement" && node.parent.parent?.id === owner?.id) {
        bind(scope, left.text, { kind: "assignment", node: value });
      } else {
        bindTarget(scope, left);
      }
    }
    if (node.type === "augmented_assignment" || node.type === "for_statement" || node.type === "for_in_clause") {
      bindTarget(scopeOf(node), node.childForFieldName("left"));
    }
    if (node.type === "as_pattern") bindTarget(scopeOf(node), node.childForFieldName("alias"));
    if (node.type === "named_expression") bindTarget(scopeOf(node), node.childForFieldName("name"));
    if (canRegisterRoutes && node.type === "call") routeCalls.push(node);
  });

  function imported(name: string, at: TSNode): { qualified: string; scopeId?: string } | null {
    const parts = name.split(".");
    const head = parts[0]!;
    const origin = scopeOf(at);
    for (let scope: TSNode | null = origin; scope; scope = outerScope(scope)) {
      if (bindings.get(scope.id)?.has(head)) return null;
      const local = scope.id === root.id ? undefined : scopeId(scope);
      const scopeImports = imports.get(local ?? "module");
      for (let length = parts.length; length > 0; length--) {
        const prefix = parts.slice(0, length).join(".");
        if (!scopeImports?.has(prefix)) continue;
        const binding = scopeImports.get(prefix);
        if (!binding || (scope.id === origin.id && binding.line > spanOf(at).start)) return null;
        return { qualified: [binding.qualified, ...parts.slice(length)].join("."), ...(local ? { scopeId: local } : {}) };
      }
      if (scopeImports && [...scopeImports.keys()].some(key => key.startsWith(`${head}.`))) return null;
    }
    return null;
  }

  function staticPattern(node: TSNode | undefined): string | null {
    if (node?.type === "string" && !node.namedChildren.some(child => child.type === "interpolation")) return literalText(node);
    if (node?.type === "concatenated_string") {
      const parts = node.namedChildren.map(staticPattern);
      return parts.includes(null) ? null : parts.join("");
    }
    if (node?.type === "call") {
      const name = referenceName(node.childForFieldName("function"));
      if (name && imported(name, node)?.qualified === "django.utils.translation.gettext_lazy") {
        return staticPattern(argument(node, "message", 0));
      }
    }
    return null;
  }

  function localBinding(name: string, node: TSNode): { binding: Binding; scope: TSNode } | null {
    const origin = scopeOf(node);
    for (let scope: TSNode | null = origin; scope; scope = outerScope(scope)) {
      const scopeBindings = bindings.get(scope.id);
      const scopeImports = imports.get(scope.id === root.id ? "module" : scopeId(scope));
      if (scopeBindings?.has(name)) {
        const binding = scopeBindings.get(name) ?? null;
        if (!binding || scopeImports?.has(name) || (scope.id === origin.id && binding.node.startIndex >= node.startIndex)) {
          return { binding: null, scope };
        }
        return { binding, scope };
      }
      if (scopeImports && (scopeImports.has(name) || [...scopeImports.keys()].some(key => key.startsWith(`${name}.`)))) {
        return { binding: null, scope };
      }
    }
    return null;
  }

  function adminWrapper(callee: string, at: TSNode): boolean {
    const local = localBinding(callee, at);
    if (local?.binding?.kind !== "function" || local.scope.id === root.id) return false;
    const wrapper = local.binding.node;
    const firstParameter = wrapper.childForFieldName("parameters")?.namedChild(0);
    const body = wrapper.childForFieldName("body");
    const last = body?.namedChildren.filter(child => child.type !== "comment").at(-1);
    const result = last?.type === "return_statement" ? last.namedChild(0) : null;
    if (result?.type !== "call" || !firstParameter) return false;
    const name = referenceName(result.childForFieldName("function"));
    const viewName = parameterName(firstParameter);
    if (!name || imported(name, result)?.qualified !== "functools.update_wrapper" || argument(result, "wrapped", 1)?.text !== viewName) return false;
    const innerName = referenceName(argument(result, "wrapper", 0));
    const inner = innerName && localBinding(innerName, result)?.binding;
    if (!inner || inner.kind !== "function") return false;
    const forward = inner.node.childForFieldName("body")?.namedChildren.find(child => child.type === "return_statement");
    const returned = forward?.namedChild(0);
    const innerCall = returned?.type === "call" ? returned.childForFieldName("function") : null;
    if (innerCall?.type !== "call") return false;
    const decorator = referenceName(innerCall.childForFieldName("function"));
    return !!decorator?.endsWith(".admin_view") && argument(innerCall, "view", 0)?.text === viewName;
  }

  function unwrapView(node: TSNode, allowAdminWrappers: boolean): TSNode {
    while (node.type === "call" || node.type === "parenthesized_expression") {
      if (node.type === "parenthesized_expression") {
        const inner = node.namedChild(0);
        if (!inner) break;
        node = inner;
        continue;
      }
      const callee = node.childForFieldName("function");
      const name = referenceName(callee);
      const qualified = name && imported(name, node)?.qualified;
      const decorator = callee?.type === "call" && referenceName(callee.childForFieldName("function"));
      const decoratorFactory = decorator && imported(decorator, callee!)?.qualified;
      const wrapsView = (qualified && DIRECT_VIEW_DECORATORS.has(qualified)) ||
        (decoratorFactory && DJANGO_VIEW_DECORATORS.has(decoratorFactory)) ||
        (name && allowAdminWrappers && adminWrapper(name, node));
      const wrapped = qualified === "functools.update_wrapper" ? argument(node, "wrapper", 0)
        : qualified === "functools.partial" ? argument(node, "func", 0)
          : wrapsView ? argument(node, "view_func", 0) : undefined;
      if (!wrapped) break;
      node = wrapped;
    }
    return node;
  }

  function viewReference(node: TSNode, followAssignments: boolean, seen = new Set<number>()): DjangoViewReference | null {
    node = unwrapView(node, followAssignments);
    if (seen.has(node.id)) return null;
    seen.add(node.id);
    const callee = node.type === "call" ? node.childForFieldName("function") : null;
    const classView = callee?.type === "attribute" && callee.childForFieldName("attribute")?.text === "as_view";
    const kind = classView ? "class-view" : callee ? "instance" : "reference";
    const name = referenceName(classView ? callee.childForFieldName("object") : callee ?? node);
    if (!name) return null;
    const targetImport = imported(name, node);
    if (kind === "instance" && targetImport) {
      if (INCLUDES.has(targetImport.qualified)) return { name, kind: "mount" };
      if (DJANGO_VIEW_DECORATORS.has(targetImport.qualified)) return { name, kind: "decorator" };
    }
    const wrappedNode = kind === "instance" && followAssignments ? argument(node, "view", 0) : undefined;
    const wrapped = wrappedNode ? viewReference(wrappedNode, true, seen) : null;
    if (targetImport) {
      return { name, kind, ...(targetImport.scopeId ? { scopeId: targetImport.scopeId } : {}), ...(wrapped ? { wrapped } : {}) };
    }

    const [head, ...members] = name.split(".");
    const member = members[0];
    const scope = scopeOf(node);
    const cls = scope.type === "function_definition" && scope.parent?.type === "block" && scope.parent.parent?.type === "class_definition"
      ? scope.parent.parent : null;
    const decorated = scope.parent?.type === "decorated_definition" ? scope.parent : null;
    const methodClass = decorated?.parent?.parent?.type === "class_definition" ? decorated.parent.parent : cls;
    const receiver = receivers.get(scope.id);
    if (methodClass && member && head === receiver &&
      !decorated?.namedChildren.some(child => child.type === "decorator" && /^@(?:builtins\.)?staticmethod\b/.test(child.text))) {
      const method = bindings.get(methodClass.id)?.get(member);
      if (kind === "reference" && members.length === 1 && method?.kind === "function") {
        const owner = method.node.parent;
        if (owner?.type === "decorated_definition" && decoratorTexts(owner).some(isPropertyDecorator)) return null;
        return { name, kind, declaration: scopeId(method.node) };
      }
      const className = methodClass.childForFieldName("name")?.text;
      if (className && !bindings.get(methodClass.id)?.has(member)) {
        return { name: members.join("."), kind, receiverClass: className, ...(wrapped ? { wrapped } : {}) };
      }
      return null;
    }

    const local = localBinding(head!, node);
    if (local) {
      if (!local.binding) return null;
      if (followAssignments && local.binding.kind === "assignment" && !member && kind === "reference") {
        return viewReference(local.binding.node, true, seen);
      }
      if (!member && kind === "reference" && local.binding.kind === "function") {
        return { name, kind, declaration: scopeId(local.binding.node) };
      }
      if (local.scope.id !== root.id) return null;
    }
    return { name, kind, ...(wrapped ? { wrapped } : {}) };
  }

  // Store module aliases even in view files that never import django.urls.
  const moduleBindings = bindings.get(root.id);
  if (moduleBindings) {
    const aliases = new Map<string, DjangoViewReference | null>();
    for (const [name, binding] of moduleBindings) {
      if (binding?.kind === "assignment") aliases.set(name, viewReference(binding.node, false));
      else if (!binding) aliases.set(name, null);
    }
    if (aliases.size) out.djangoViewAliases = aliases;
  }

  for (const call of routeCalls) {
    const callee = referenceName(call.childForFieldName("function"));
    const factory = callee && imported(callee, call)?.qualified;
    if (!factory || !ROUTE_FACTORIES.has(factory)) continue;
    const raw = staticPattern(argument(call, "route", 0));
    const value = argument(call, "view", 1);
    if (raw === null || !value) continue;
    const view = unwrapView(value, true);
    if (["list", "tuple", "string", "integer", "float", "none", "true", "false", "dictionary", "set"].includes(view.type)) continue;

    const reference = viewReference(view, true);
    if (reference?.kind === "mount") continue;
    out.routes.push({
      receiver: "django",
      method: "UNSPECIFIED",
      routePath: factory.endsWith(".re_path") ? raw : "/" + normaliseFlaskPath(raw).replace(/^\/+/, ""),
      handlerNames: reference ? [reference.name] : [],
      django: { offset: call.startIndex, view: reference },
      hasInlineHandler: view.type === "lambda",
      decoratedFunctionName: null,
      span: spanOf(call),
      filePath: file.path,
    });
  }
}
