import { resolvePythonModule } from "./python-module";
import type { RawFunction } from "@/lib/pipeline/types";
import type { ClassifierContext } from "./context";

export function pythonCallResolver({ stage1, callableIds, classIds }: ClassifierContext, kind: "function" | "class" = "function") {
  const files = new Map(stage1.parsed.filter(({ file }) => file.language === "python")
    .map((parsed) => [parsed.file.path, parsed]));
  const declarations = new Map<string, string | null>();
  function add(key: string, id: string) {
    declarations.set(key, declarations.has(key) ? null : id);
  }

  for (const [path, parsed] of files) {
    if (kind === "class") {
      for (const cls of parsed.classes) {
        if (cls.pythonModuleLevel) add(`${path}:${cls.name}`, classIds.get(cls)!);
      }
      continue;
    }
    for (const fn of parsed.functions) {
      if (!fn.pythonScope || fn.pythonScope.kind === "nested") continue;
      const name = fn.pythonScope.kind === "method" ? `${fn.className}.${fn.name}` : fn.name;
      const key = `${path}:${name}`;
      add(key, callableIds.get(fn)!);
    }
  }

  const bindingsByFile = new Map([...files].map(([path, parsed]) => {
    const bindings = new Map<string, { source: string; member: string | null } | null>();
    for (const imp of parsed.imports) {
      for (const { local, member, scopeId } of imp.pythonBindings ?? []) {
        if (scopeId) continue;
        bindings.set(local, bindings.has(local) ? null : { source: imp.source, member });
      }
    }
    return [path, bindings] as const;
  }));
  const localBindingsByFile = new Map([...files].map(([path, parsed]) => {
    const scoped = new Map<string, Map<string, { source: string; member: string | null } | null>>();
    for (const imp of parsed.imports) {
      for (const { local, member, scopeId } of imp.pythonBindings ?? []) {
        if (!scopeId) continue;
        const bindings = scoped.get(scopeId) ?? new Map<string, { source: string; member: string | null } | null>();
        bindings.set(local, bindings.has(local) ? null : { source: imp.source, member });
        scoped.set(scopeId, bindings);
      }
    }
    return [path, scoped] as const;
  }));

  function resolveReference(name: string, path: string, visited: Set<string>, scopeId?: string): string | null {
    const key = `${path}:${name}`;
    if (visited.has(key)) return null;
    visited.add(key);
    const parts = name.split(".");

    const scopedBindings = scopeId ? localBindingsByFile.get(path)?.get(scopeId) : undefined;
    const bindings = scopedBindings ?? bindingsByFile.get(path);
    for (let length = parts.length; length > 0; length--) {
      const prefix = parts.slice(0, length).join(".");
      if (!bindings?.has(prefix)) continue;
      const binding = bindings.get(prefix);
      if (!binding) return null;
      const { source, member } = binding;
      const remainder = parts.slice(length);
      const module = resolvePythonModule(source, path, files);
      const exportedName = member ? [member, ...remainder].join(".") : remainder.join(".");
      const target = module && exportedName ? resolveReference(exportedName, module, visited) : null;
      if (target) return target;
      if (!member || remainder.length === 0) return null;

      // A from-import may bind a submodule, including `from . import views`.
      const separator = source.endsWith(".") ? "" : ".";
      const submodule = resolvePythonModule(`${source}${separator}${member}`, path, files);
      return submodule ? resolveReference(remainder.join("."), submodule, visited) : null;
    }

    return declarations.get(key) ?? null;
  }

  return (name: string, path: string, caller?: RawFunction): string | null => {
    if (!/^[_\p{L}][\p{L}\p{M}\p{N}_.]*$/u.test(name) || caller?.pythonScope?.kind === "nested") return null;

    const parts = name.split(".");
    if (caller && parts.length === 2 && caller.pythonScope?.receiver === parts[0]) {
      return declarations.get(`${path}:${caller.className}.${parts[1]}`) ?? null;
    }
    return resolveReference(name, path, new Set(), caller?.pythonScopeId);
  };
}
