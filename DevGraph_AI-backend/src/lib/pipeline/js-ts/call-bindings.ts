import type { Node as TSNode } from "web-tree-sitter";
import { literalText, walk } from "@/lib/pipeline/ast-engine";
import type { JsCall } from "@/lib/pipeline/types";
import { CLASS_NODE_TYPES, FUNCTION_NODE_TYPES, findChildOfType } from "./syntax";

type Target = JsCall | { kind: "namespace"; source: string };
type Scope = {
  node: TSNode;
  parent: Scope | null;
  execution: Scope;
  thisMethod: TSNode | null;
  bindings: Map<string, Binding>;
};
type Binding = {
  target: Target | null;
  initializedAt?: number;
  execution?: Scope;
  requireScope?: Scope;
  writes: { end: number; scope: Scope; member?: string | null }[];
};
type Site = { node: TSNode; scope: Scope };
type WriteSite = Site & { end: number };

const BLOCK_SCOPES = new Set([
  "statement_block", "catch_clause", "for_statement", "for_in_statement", "switch_body", "internal_module",
]);
const EXECUTION_SCOPES = new Set([...FUNCTION_NODE_TYPES, "class_static_block"]);
const FUNCTION_DECLARATIONS = new Set(["function_declaration", "generator_function_declaration"]);
const FUNCTION_VALUES = new Set(["function_expression", "generator_function", "arrow_function"]);
const IDENTIFIERS = new Set(["identifier", "type_identifier", "shorthand_property_identifier_pattern"]);
const WRAPPERS = new Set([
  "parenthesized_expression", "as_expression", "satisfies_expression", "non_null_expression", "instantiation_expression",
]);

export function collectCallBindings(root: TSNode): {
  callees: Map<number, string[]>;
  calls: Map<number, JsCall[]>;
  exports: Map<number, string[]>;
} {
  const moduleScope = createScope(root, null);
  const calls: Site[] = [];
  const writes: WriteSite[] = [];
  const exports: Site[] = [];
  const pending = [{ node: root, scope: moduleScope }];

  while (pending.length) {
    const { node, scope: inherited } = pending.pop()!;
    const type = node.type;
    const scope = BLOCK_SCOPES.has(type) || EXECUTION_SCOPES.has(type) || CLASS_NODE_TYPES.has(type)
      ? createScope(node, inherited) : inherited;

    if (FUNCTION_NODE_TYPES.has(type)) {
      const name = node.childForFieldName("name");
      if (name && (FUNCTION_DECLARATIONS.has(type) || FUNCTION_VALUES.has(type))) {
        bind(FUNCTION_DECLARATIONS.has(type) ? inherited : scope, name.text, localTarget(node));
      }
      const parameters = node.childForFieldName("parameters")?.namedChildren ?? [node.childForFieldName("parameter")];
      for (const parameter of parameters) bindPattern(scope, parameter);
    } else if (CLASS_NODE_TYPES.has(type)) {
      const name = node.childForFieldName("name");
      if (name) bind(type === "class" ? scope : inherited, name.text, null);
    } else if (type === "variable_declarator") {
      bindVariable(node, scope);
    } else if (type === "import_statement") {
      bindImports(node, scope);
    } else if (type === "catch_clause") {
      bindPattern(scope, node.childForFieldName("parameter"));
    } else if (type === "for_in_statement") {
      const left = node.childForFieldName("left");
      const kind = node.childForFieldName("kind");
      if (kind) bindPattern(kind.type === "var" ? scope.execution : scope, left);
      else if (left) writes.push({ node: left, scope, end: node.childForFieldName("right")?.endIndex ?? left.endIndex });
    } else if (type === "enum_declaration" || type === "internal_module") {
      const name = node.childForFieldName("name");
      if (name && IDENTIFIERS.has(name.type)) bind(inherited, name.text, null);
    } else if (type === "call_expression") {
      const body = scope.execution.node.childForFieldName("body");
      if (body && FUNCTION_NODE_TYPES.has(scope.execution.node.type) && node.startIndex >= body.startIndex) {
        calls.push({ node, scope });
      }
    } else if (type === "export_statement" && scope === moduleScope) {
      exports.push({ node, scope });
    } else if (type === "assignment_expression" || type === "augmented_assignment_expression") {
      const left = node.childForFieldName("left");
      if (left) writes.push({ node: left, scope, end: node.endIndex });
      if (type === "assignment_expression" && node.parent?.type === "expression_statement" && node.parent.parent?.type === "program") {
        exports.push({ node, scope });
      }
    } else if (type === "update_expression" || type === "unary_expression" && node.childForFieldName("operator")?.type === "delete") {
      const argument = node.childForFieldName("argument");
      if (argument) writes.push({ node: argument, scope, end: node.endIndex });
    }

    const children = node.namedChildren;
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (child) pending.push({ node: child, scope });
    }
  }

  for (const { node, scope, end } of writes) {
    for (const target of patternTargets(node)) {
      const member = memberReference(target);
      const receiver = member?.receiver ?? target;
      if (!IDENTIFIERS.has(receiver.type)) continue;
      lookup(scope, receiver.text)?.writes.push({ end, scope, ...(member ? { member: member.name } : {}) });
    }
  }

  const callees = new Map<number, Set<string>>();
  const callsByDeclaration = new Map<number, Map<string, JsCall>>();
  for (const site of calls) {
    const declaration = site.scope.execution.node.startIndex;
    const callee = site.node.childForFieldName("function");
    const name = rawCalleeName(callee);
    if (name) {
      const names = callees.get(declaration) ?? new Set<string>();
      names.add(name);
      callees.set(declaration, names);
    }
    const target = resolveCall(site, callee);
    if (!target) continue;
    const resolved = callsByDeclaration.get(declaration) ?? new Map<string, JsCall>();
    resolved.set(JSON.stringify(target), target);
    callsByDeclaration.set(declaration, resolved);
  }

  return {
    callees: new Map([...callees].map(([declaration, names]) => [declaration, [...names]])),
    calls: new Map([...callsByDeclaration].map(([declaration, resolved]) => [declaration, [...resolved.values()]])),
    exports: collectExportedNames(exports),
  };
}

function createScope(node: TSNode, parent: Scope | null): Scope {
  const method = node.type === "method_definition" && node.parent?.type === "class_body" ? node : null;
  const ownsThis = EXECUTION_SCOPES.has(node.type) && node.type !== "arrow_function" || CLASS_NODE_TYPES.has(node.type);
  const scope = { node, parent, thisMethod: ownsThis ? method : parent?.thisMethod ?? null, bindings: new Map<string, Binding>() } as Scope;
  scope.execution = parent && !EXECUTION_SCOPES.has(node.type) ? parent.execution : scope;
  return scope;
}

function bind(scope: Scope, name: string, target: Target | null, details?: Pick<Binding, "initializedAt" | "execution" | "requireScope">) {
  scope.bindings.set(name, { ...details, target: scope.bindings.has(name) ? null : target, writes: [] });
}

function lookup(scope: Scope, name: string): Binding | undefined {
  for (let current: Scope | null = scope; current; current = current.parent) {
    const binding = current.bindings.get(name);
    if (binding) return binding;
  }
  return undefined;
}

function patternTargets(pattern: TSNode | null): TSNode[] {
  if (!pattern) return [];
  switch (pattern.type) {
    case "array_pattern":
    case "object_pattern": return pattern.namedChildren.flatMap(patternTargets);
    case "required_parameter":
    case "optional_parameter": return patternTargets(pattern.childForFieldName("pattern"));
    case "assignment_pattern":
    case "object_assignment_pattern": return patternTargets(pattern.childForFieldName("left"));
    case "pair_pattern": return patternTargets(pattern.childForFieldName("value"));
    case "rest_pattern": return patternTargets(pattern.namedChild(0));
    default: return [pattern];
  }
}

function bindPattern(scope: Scope, pattern: TSNode | null) {
  for (const name of patternTargets(pattern)) {
    if (IDENTIFIERS.has(name.type)) bind(scope, name.text, null);
  }
}

function valueOf(node: TSNode | null): TSNode | null {
  while (node && WRAPPERS.has(node.type)) node = node.namedChild(0);
  return node;
}

function localTarget(node: TSNode): JsCall {
  return { kind: "local", declaration: node.startIndex };
}

function bindVariable(node: TSNode, initializerScope: Scope) {
  const pattern = node.childForFieldName("name");
  if (!pattern) return;
  const scope = node.parent?.type === "variable_declaration" ? initializerScope.execution : initializerScope;
  const value = valueOf(node.childForFieldName("value"));
  const details = { initializedAt: node.endIndex, execution: scope.execution };
  const member = value && memberReference(value);
  const source = requireSource(member?.receiver ?? value);
  if (IDENTIFIERS.has(pattern.type)) {
    const target = value && FUNCTION_VALUES.has(value.type) ? localTarget(value)
      : source && member?.name ? { kind: "import", source, member: member.name } as const
      : source && !member ? { kind: "namespace", source } as const : null;
    bind(scope, pattern.text, target, { ...details, ...(source ? { requireScope: initializerScope } : {}) });
    return;
  }
  if (pattern.type !== "object_pattern" || !source || member) {
    bindPattern(scope, pattern);
    return;
  }
  for (const property of pattern.namedChildren) {
    if (!property) continue;
    const key = property.type === "pair_pattern" ? property.childForFieldName("key") : property;
    const name = property.type === "pair_pattern" ? property.childForFieldName("value") : property;
    if (name && IDENTIFIERS.has(name.type) && key && ["property_identifier", "string", "shorthand_property_identifier_pattern"].includes(key.type)) {
      bind(scope, name.text, { kind: "import", source, member: literalText(key)! }, { ...details, requireScope: initializerScope });
    } else {
      bindPattern(scope, property);
    }
  }
}

function bindImports(node: TSNode, scope: Scope) {
  const source = literalText(node.childForFieldName("source"));
  if (!source || node.children.some((child) => child.type === "type")) return;
  const clause = findChildOfType(node, "import_clause");
  if (!clause) return;
  for (const child of clause.namedChildren) {
    if (child?.type === "identifier") bind(scope, child.text, { kind: "import", source, member: "default" });
  }
  walk(clause, (part) => {
    if (part.type === "namespace_import") {
      const local = findChildOfType(part, "identifier");
      if (local) bind(scope, local.text, { kind: "namespace", source });
    } else if (part.type === "import_specifier" && !part.children.some((child) => child.type === "type")) {
      const imported = part.childForFieldName("name");
      const local = part.childForFieldName("alias") ?? imported;
      if (imported && local) bind(scope, local.text, { kind: "import", source, member: literalText(imported)! });
    }
  });
}

function requireSource(node: TSNode | null): string | null {
  if (node?.type !== "call_expression" || node.childForFieldName("function")?.text !== "require") return null;
  const arg = node.childForFieldName("arguments")?.namedChild(0);
  return arg?.type === "string" ? literalText(arg) : null;
}

function memberReference(node: TSNode): { receiver: TSNode; name: string | null } | null {
  if (node.type !== "member_expression" && node.type !== "subscript_expression") return null;
  const receiver = valueOf(node.childForFieldName("object"));
  if (!receiver) return null;
  const member = node.childForFieldName("property") ?? node.childForFieldName("index");
  const name = member && ["string", "property_identifier", "private_property_identifier"].includes(member.type) ? literalText(member) : null;
  return { receiver, name };
}

function bindingTarget(scope: Scope, name: string, at: number, member: string | null = null): Target | null {
  const binding = lookup(scope, name);
  if (!binding?.target || binding.requireScope && lookup(binding.requireScope, "require")) return null;
  if (binding.execution === scope.execution && binding.initializedAt !== undefined && binding.initializedAt > at) return null;
  if (binding.writes.some((write) => (write.member === undefined || member !== null && (write.member === null || write.member === member))
    && (write.scope.execution !== scope.execution || write.end <= at))) return null;
  return binding.target;
}

function rawCalleeName(callee: TSNode | null): string | null {
  if (callee?.type === "identifier") return callee.text;
  if (callee?.type !== "member_expression") return null;
  const object = callee.childForFieldName("object")?.text;
  const property = callee.childForFieldName("property")?.text;
  return object && property ? `${object}.${property}` : null;
}

function resolveCall({ node, scope }: Site, expression: TSNode | null): JsCall | null {
  const callee = valueOf(expression);
  if (!callee) return null;
  if (callee.type === "identifier") {
    const target = bindingTarget(scope, callee.text, node.startIndex);
    return target?.kind === "namespace" ? null : target;
  }
  const member = memberReference(callee);
  if (!member?.name) return null;
  if (member.receiver.type === "this") return resolveMethod(scope.thisMethod, member.name);
  if (member.receiver.type !== "identifier") return null;
  const target = bindingTarget(scope, member.receiver.text, node.startIndex, member.name);
  return target?.kind === "namespace" ? { kind: "import", source: target.source, member: member.name } : null;
}

function resolveMethod(method: TSNode | null, name: string): JsCall | null {
  if (!method || name === "constructor") return null;
  const isStatic = method.children.some((child) => child.type === "static");
  const members = method.parent?.namedChildren.filter((child) =>
    (child?.childForFieldName("name") ?? child?.childForFieldName("property"))?.text === name
    && child?.children.some((part) => part.type === "static") === isStatic,
  ) ?? [];
  const target = members[0];
  if (members.length !== 1 || target?.type !== "method_definition"
    || target.children.some((child) => child.type === "get" || child.type === "set")) return null;
  return localTarget(target);
}

function collectExportedNames(sites: Site[]): Map<number, string[]> {
  const esm = new Map<string, number | null>();
  const commonjs = new Map<string, number | null>();
  let exportsAlias = true;
  for (const { node, scope } of sites) {
    const candidates = node.type === "export_statement" ? esm : commonjs;
    function exportValue(name: string, expression: TSNode | null, at = node.endIndex) {
      const value = valueOf(expression);
      const target = value && (FUNCTION_VALUES.has(value.type) || FUNCTION_DECLARATIONS.has(value.type)) ? localTarget(value)
        : value && (IDENTIFIERS.has(value.type) || value.type === "shorthand_property_identifier") ? bindingTarget(scope, value.text, at) : null;
      candidates.set(name, target?.kind === "local" ? target.declaration : null);
    }

    if (node.type === "export_statement") {
      if (node.childForFieldName("source") || node.children.some((child) => child.type === "type")) continue;
      const declaration = node.childForFieldName("declaration");
      if (node.children.some((child) => child.type === "default")) {
        const name = declaration?.childForFieldName("name");
        if (name && declaration && FUNCTION_DECLARATIONS.has(declaration.type)) exportValue("default", name, Number.POSITIVE_INFINITY);
        else exportValue("default", declaration ?? node.childForFieldName("value"));
      } else if (declaration?.type === "lexical_declaration" || declaration?.type === "variable_declaration") {
        for (const variable of declaration.namedChildren) {
          const name = variable?.childForFieldName("name");
          if (name?.type === "identifier") exportValue(name.text, name, Number.POSITIVE_INFINITY);
        }
      } else if (declaration && FUNCTION_DECLARATIONS.has(declaration.type)) {
        const name = declaration.childForFieldName("name");
        if (name) exportValue(name.text, name, Number.POSITIVE_INFINITY);
      } else {
        const clause = findChildOfType(node, "export_clause");
        for (const specifier of clause?.namedChildren ?? []) {
          if (specifier?.type !== "export_specifier" || specifier.children.some((child) => child.type === "type")) continue;
          const local = specifier.childForFieldName("name");
          const name = literalText(specifier.childForFieldName("alias") ?? local);
          if (name) exportValue(name, local, Number.POSITIVE_INFINITY);
        }
      }
      continue;
    }

    const left = node.childForFieldName("left");
    const right = node.childForFieldName("right");
    if (left?.type === "identifier" && left.text === "exports" && !lookup(scope, "exports")) {
      exportsAlias = isModuleExports(right, scope);
      continue;
    }
    const property = left && memberReference(left);
    const receiver = property?.receiver;
    if (!property || !receiver) continue;
    if ((exportsAlias && receiver.type === "identifier" && receiver.text === "exports" && !lookup(scope, "exports"))
      || isModuleExports(receiver, scope)) {
      if (property.name) exportValue(property.name, right);
      else candidates.clear();
    } else if (isModuleExports(left, scope)) {
      if (isModuleExports(right, scope) || (exportsAlias && right?.text === "exports" && !lookup(scope, "exports"))) continue;
      exportsAlias = false;
      candidates.clear();
      if (right?.type !== "object") {
        exportValue("default", right);
        continue;
      }
      for (const child of right.namedChildren) {
        if (!child) continue;
        if (child.type === "shorthand_property_identifier") exportValue(child.text, child);
        else if (child.type === "pair" || child.type === "method_definition") {
          const key = child.childForFieldName("key") ?? child.childForFieldName("name");
          if (!key || !["property_identifier", "string"].includes(key.type)) candidates.clear();
          else if (child.type === "pair") exportValue(literalText(key)!, child.childForFieldName("value"));
          else {
            const accessor = child.children.some((part) => part.type === "get" || part.type === "set");
            candidates.set(literalText(key)!, accessor ? null : child.startIndex);
          }
        } else if (child.type === "spread_element") {
          candidates.clear();
        }
      }
    }
  }
  const result = new Map<number, string[]>();
  for (const [name, declaration] of new Map([...commonjs, ...esm])) {
    if (declaration === null) continue;
    const names = result.get(declaration) ?? [];
    names.push(name);
    result.set(declaration, names);
  }
  return result;
}

function isModuleExports(node: TSNode | null, scope: Scope): boolean {
  const member = node && memberReference(node);
  return member?.name === "exports" && member.receiver.type === "identifier"
    && member.receiver.text === "module" && !lookup(scope, "module");
}
