import type { DjangoViewReference, RawClass } from "@/lib/pipeline/types";
import type { ClassifierContext } from "./context";
import { isPropertyDecorator } from "../python/syntax";
import { resolvePythonModule } from "./python-module";

type FunctionSymbol = { kind: "function"; id: string };
type ClassSymbol = { kind: "class"; path: string; declaration: RawClass; id: string };
type Symbol = FunctionSymbol | ClassSymbol | { kind: "instance" | "class-view"; cls: ClassSymbol }
  | { kind: "admin-class" | "model-admin-class" | "admin-instance" | "decorator" | "mount" };
type ImportBinding = { source: string; member: string | null };

const adminClasses = new Set(["django.contrib.admin.AdminSite", "django.contrib.admin.sites.AdminSite"]);
const adminInstances = new Set(["django.contrib.admin.site", "django.contrib.admin.sites.site"]);
const modelAdminClasses = new Set(["django.contrib.admin.ModelAdmin", "django.contrib.admin.options.ModelAdmin"]);

function addUnique<T>(entries: Map<string, T | null>, name: string, value: T) {
  entries.set(name, entries.has(name) ? null : value);
}

export function djangoViewResolver({ stage1, callableIds, classIds }: ClassifierContext) {
  const files = new Map(stage1.parsed.filter(({ file }) => file.language === "python").map(parsed => {
    const functions = new Map<string, string | null>();
    const declarations = new Map<string, string>();
    const methods = new Map<RawClass, Map<string, string | null>>();
    const classes = new Map<string, ClassSymbol | null>();
    const imports = new Map<string, Map<string, ImportBinding | null>>();

    for (const cls of parsed.classes) {
      if (cls.pythonModuleLevel) addUnique(classes, cls.name, { kind: "class", path: parsed.file.path, declaration: cls, id: classIds.get(cls)! });
    }
    for (const fn of parsed.functions) {
      const id = callableIds.get(fn)!;
      if (fn.pythonScopeId) declarations.set(fn.pythonScopeId, id);
      if (fn.pythonScope?.kind === "module") addUnique(functions, fn.name, id);
      if (fn.pythonScope?.kind !== "method" || !fn.className) continue;
      const cls = classes.get(fn.className);
      if (!cls || cls.declaration.span.start > fn.span.start || cls.declaration.span.end < fn.span.end) continue;
      const classMethods = methods.get(cls.declaration) ?? new Map<string, string | null>();
      const property = fn.decorators.some(isPropertyDecorator);
      addUnique(classMethods, fn.name, property ? null : id);
      methods.set(cls.declaration, classMethods);
    }
    for (const imp of parsed.imports) {
      for (const { local, member, scopeId = "module" } of imp.pythonBindings ?? []) {
        const scope = imports.get(scopeId) ?? new Map<string, ImportBinding | null>();
        addUnique(scope, local, { source: imp.source, member });
        imports.set(scopeId, scope);
      }
    }
    return [parsed.file.path, { functions, declarations, classes, imports, methods, aliases: parsed.djangoViewAliases }] as const;
  }));

  function property(symbol: Symbol, name: string, active: Set<string>): Symbol | null {
    if (symbol.kind === "admin-instance" && name === "urls") return { kind: "mount" };
    if (symbol.kind === "admin-instance" && name === "admin_view") return { kind: "decorator" };
    if (symbol.kind !== "class" && symbol.kind !== "instance") return null;
    const cls = symbol.kind === "class" ? symbol : symbol.cls;
    if (symbol.kind === "instance") {
      if (cls.path === "django/contrib/admin/sites.py" && cls.declaration.name === "AdminSite") {
        const adminProperty = property({ kind: "admin-instance" }, name, active);
        if (adminProperty) return adminProperty;
      }
      if (cls.path === "django/contrib/admin/options.py" && cls.declaration.name === "ModelAdmin" && name === "admin_site") {
        return { kind: "admin-instance" };
      }
    }
    const key = `${cls.path}:${cls.id}:${symbol.kind}.${name}`;
    if (active.has(key) || active.size >= 48) return null;
    active.add(key);
    try {
      const methods = files.get(cls.path)?.methods.get(cls.declaration);
      if (methods?.has(name)) {
        const id = methods.get(name);
        return id ? { kind: "function", id } : null;
      }
      if (cls.declaration.fields.some(field => field.name === name)) return null;
      // Multiple bases need Python's full method-resolution order.
      const [base, ...more] = cls.declaration.bases;
      if (!base || more.length) return null;
      const parent = lookup(base, cls.path, active);
      if (symbol.kind === "instance") {
        if (parent?.kind === "admin-class") return property({ kind: "admin-instance" }, name, active);
        if (parent?.kind === "model-admin-class" && name === "admin_site") return { kind: "admin-instance" };
      }
      if (parent?.kind !== "class") return null;
      return property(symbol.kind === "class" ? parent : { kind: "instance", cls: parent }, name, active);
    } finally {
      active.delete(key);
    }
  }

  function members(symbol: Symbol | null, parts: string[], active: Set<string>): Symbol | null {
    for (const part of parts) {
      if (!symbol) return null;
      symbol = property(symbol, part, active);
    }
    return symbol;
  }

  function resolveImport({ source, member }: ImportBinding, parts: string[], path: string, active: Set<string>): Symbol | null {
    const qualified = [source, member, ...parts].filter(Boolean).join(".");
    if (adminClasses.has(qualified)) {
      return lookup("AdminSite", "django/contrib/admin/sites.py", active) ?? { kind: "admin-class" };
    }
    if (modelAdminClasses.has(qualified)) {
      return lookup("ModelAdmin", "django/contrib/admin/options.py", active) ?? { kind: "model-admin-class" };
    }
    if (adminInstances.has(qualified)) return { kind: "admin-instance" };
    if (qualified.endsWith(".urls") && adminInstances.has(qualified.slice(0, -".urls".length))) return { kind: "mount" };

    const file = resolvePythonModule(source, path, files);
    const exported = member ? [member, ...parts] : parts;
    const direct = file && exported.length ? lookup(exported.join("."), file, active) : null;
    if (direct) return direct;
    // A package from-import may bind a submodule, including `from . import views`.
    const maxPrefix = exported.length - 1;
    for (let prefix = 1; prefix <= maxPrefix; prefix++) {
      const separator = source.endsWith(".") ? "" : ".";
      const submodule = resolvePythonModule(`${source}${separator}${exported.slice(0, prefix).join(".")}`, path, files);
      if (submodule) return lookup(exported.slice(prefix).join("."), submodule, active);
    }
    return null;
  }

  function lookup(name: string, path: string, active: Set<string>, scope = "module"): Symbol | null {
    const key = `${path}:${scope}:${name}`;
    if (active.has(key) || active.size >= 48) return null;
    const file = files.get(path);
    const [head, ...tail] = name.split(".");
    if (!file || !head) return null;
    active.add(key);
    try {
      if (scope === "module" && file.aliases?.has(head)) {
        const alias = file.aliases.get(head);
        return alias ? members(resolve(alias, path, active), tail, active) : null;
      }
      const imports = file.imports.get(scope);
      const parts = [head, ...tail];
      for (let length = parts.length; length > 0; length--) {
        const prefix = parts.slice(0, length).join(".");
        if (!imports?.has(prefix)) continue;
        const binding = imports.get(prefix);
        return binding ? resolveImport(binding, parts.slice(length), path, active) : null;
      }
      if (scope !== "module") return null;
      const fn = file.functions.get(head);
      if (fn && !tail.length) return { kind: "function", id: fn };
      return members(file.classes.get(head) ?? null, tail, active);
    } finally {
      active.delete(key);
    }
  }

  function resolve(view: DjangoViewReference, path: string, active: Set<string>): Symbol | null {
    if (view.kind === "mount" || view.kind === "decorator") return { kind: view.kind };
    if (view.declaration) {
      const id = files.get(path)?.declarations.get(view.declaration);
      return id ? { kind: "function", id } : null;
    }
    const receiver = view.receiverClass ? files.get(path)?.classes.get(view.receiverClass) : null;
    const symbol = view.receiverClass
      ? receiver ? members({ kind: "instance", cls: receiver }, view.name.split("."), active) : null
      : lookup(view.name, path, active, view.scopeId);
    if (view.kind === "reference") return symbol;
    if (view.kind === "class-view" && symbol?.kind === "class") return { kind: "class-view", cls: symbol };
    if (view.kind === "instance") {
      if (symbol?.kind === "decorator" && view.wrapped) return resolve(view.wrapped, path, active);
      if (symbol?.kind === "admin-class") return { kind: "admin-instance" };
      if (symbol?.kind === "class") return { kind: "instance", cls: symbol };
    }
    return null;
  }

  return (view: DjangoViewReference | null, path: string): { target: string | null; mount: boolean } => {
    const active = new Set<string>();
    let symbol = view ? resolve(view, path, active) : null;
    if (symbol?.kind === "instance") symbol = property(symbol, "__call__", active);
    const target = symbol?.kind === "function" ? symbol.id : symbol?.kind === "class-view" ? symbol.cls.id : null;
    return { target, mount: symbol?.kind === "mount" };
  };
}
