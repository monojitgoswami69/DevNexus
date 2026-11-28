import { posix } from "node:path";

export function resolvePythonModule(source: string, importer: string, files: { has(path: string): boolean }): string | null {
  const relative = /^\.+/.exec(source)?.[0];
  const segments = source.slice(relative?.length ?? 0).split(".").filter(Boolean);
  function existing(base: string) {
    const init = posix.join(base, "__init__.py");
    if (files.has(init)) return init;
    const module = `${base}.py`;
    return files.has(module) ? module : null;
  }
  if (relative) {
    const parent = posix.dirname(importer);
    const base = posix.join(parent, ...Array<string>(relative.length - 1).fill(".."), ...segments);
    if (base === ".." || base.startsWith("../")) return null;
    return existing(base);
  }
  return existing(segments.join("/")) ?? existing(posix.join("src", ...segments));
}
