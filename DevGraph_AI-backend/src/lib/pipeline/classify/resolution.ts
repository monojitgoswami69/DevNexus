import type { Stage1Output } from "@/lib/pipeline/stage1-ast";

// ─── Import-aware module resolution ────────────────────────────────────────────

const RESOLVE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const RESOLVE_INDEX = [...RESOLVE_EXTENSIONS.map(ext => `/index${ext}`), "/index.py", "/__init__.py"];
const JS_EXTENSION_SUBSTITUTIONS: Record<string, string[]> = {
  ".js": [".ts", ".tsx"],
  ".jsx": [".tsx"],
  ".mjs": [".mts"],
  ".cjs": [".cts"],
};

interface AliasMapping { pattern: string; targets: string[] }

function extractAliasMappings(content: string, directory: string): AliasMapping[] {
  // Keep string literals intact while accepting JSONC comments and trailing commas.
  const json = content.replace(/"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, token => token.startsWith('"') ? token : "")
    .replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, token => token === "," ? "" : token);
  try {
    const options = JSON.parse(json)?.compilerOptions;
    if (!options || typeof options !== "object") return [];
    const base = typeof options.baseUrl === "string" ? options.baseUrl : "";
    const targetsFor = (targets: unknown) => Array.isArray(targets)
      ? targets.filter((target): target is string => typeof target === "string")
        .map(target => [directory, base, target].filter(Boolean).join("/"))
      : [];
    const mappings = options.paths && typeof options.paths === "object"
      ? Object.entries(options.paths).map(([pattern, targets]) => ({ pattern, targets: targetsFor(targets) }))
      : [];
    if (base && !mappings.some(({ pattern }) => pattern === "*")) {
      mappings.push({ pattern: "*", targets: targetsFor(["*"]) });
    }
    const priority = (pattern: string) => pattern.includes("*") ? pattern.indexOf("*") : Number.MAX_SAFE_INTEGER;
    return mappings.sort((a, b) => priority(b.pattern) - priority(a.pattern));
  } catch {
    return [];
  }
}

/** Each file uses the nearest tsconfig/jsconfig in its own directory tree. */
export function aliasResolverFor(
  configContents: Map<string, string>,
): (fromFile: string) => AliasMapping[] {
  const directoryOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
  const configPaths = [...configContents.keys()].sort((a, b) =>
    directoryOf(b).length - directoryOf(a).length || Number(b.endsWith("tsconfig.json")) - Number(a.endsWith("tsconfig.json")));
  const configs = configPaths.map(path => {
    const directory = directoryOf(path);
    return { directory, aliases: extractAliasMappings(configContents.get(path)!, directory) };
  });
  const cache = new Map<string, AliasMapping[]>();
  return (fromFile: string) => {
    const directory = directoryOf(fromFile);
    const cached = cache.get(directory);
    if (cached) return cached;
    const aliases = configs.find(config =>
      !config.directory || directory === config.directory || directory.startsWith(`${config.directory}/`),
    )?.aliases ?? [];
    cache.set(directory, aliases);
    return aliases;
  };
}

function tryBase(basePath: string, allFiles: Set<string>): string | null {
  const segments: string[] = [];
  for (const part of basePath.split("/")) {
    if (part === "..") {
      if (!segments.length) return null;
      segments.pop();
    } else if (part && part !== ".") {
      segments.push(part);
    }
  }
  const path = segments.join("/");
  if (allFiles.has(path)) return path;
  const extension = path.slice(path.lastIndexOf("."));
  for (const alternate of JS_EXTENSION_SUBSTITUTIONS[extension] ?? []) {
    const candidate = path.slice(0, -extension.length) + alternate;
    if (allFiles.has(candidate)) return candidate;
  }
  for (const ext of RESOLVE_EXTENSIONS) {
    if (allFiles.has(path + ext)) return path + ext;
  }
  for (const entry of RESOLVE_INDEX) {
    const candidate = path ? path + entry : entry.slice(1);
    if (allFiles.has(candidate)) return candidate;
  }
  return null;
}

export function resolveModule(
  specifier: string,
  fromFile: string,
  allFiles: Set<string>,
  aliases: AliasMapping[] = [],
): string | null {
  let basePath: string | null = null;

  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const dir = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "";
    basePath = dir ? dir + "/" + specifier : specifier;
  } else if (specifier.startsWith(".") && specifier.length > 1) {
    // Python relative import: `.models` (sibling), `..pkg.mod` (parent chain).
    const dir = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "";
    const depth = (specifier.match(/^\.+/) ?? ["."])[0].length - 1; // dots beyond the leading one
    const segments = dir ? dir.split("/") : [];
    const ancestors = segments.slice(0, Math.max(0, segments.length - depth));
    const rest = specifier.replace(/^\.+/, "").split(".");
    basePath = [...ancestors, ...rest].filter(Boolean).join("/");
  } else if (specifier === ".") {
    // `from . import views` — the current package itself.
    basePath = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "";
  } else {
    for (const { pattern, targets } of aliases) {
      const star = pattern.indexOf("*");
      const prefix = star < 0 ? pattern : pattern.slice(0, star);
      const suffix = star < 0 ? "" : pattern.slice(star + 1);
      const matches = star < 0 ? specifier === pattern
        : specifier.length >= prefix.length + suffix.length && specifier.startsWith(prefix) && specifier.endsWith(suffix);
      if (!matches) continue;
      const replacement = specifier.slice(prefix.length, specifier.length - suffix.length);
      for (const target of targets) {
        const resolved = tryBase(target.replace("*", () => replacement), allFiles);
        if (resolved) return resolved;
      }
    }
    if (!specifier.startsWith("@/") && !specifier.startsWith("~/")) return null;
    basePath = specifier.slice(2);
  }

  return tryBase(basePath, allFiles);
}

/**
 * Builds a per-file map of imported binding names → resolved source file path.
 * This is what makes cross-file CALLS resolution unambiguous: when file A
 * imports `getAuthUser` from `@/lib/server/auth` and calls `getAuthUser()`, we
 * know to resolve to the function in `lib/server/auth.ts`, not any other file
 * that happens to define a function with the same name.
 */
export function buildImportBindings(stage1: Stage1Output, aliasesFor: (fromFile: string) => AliasMapping[]): Map<string, Map<string, string>> {
  const allFiles = new Set(stage1.parsed.map((p) => p.file.path));
  const result = new Map<string, Map<string, string>>();

  for (const parsed of stage1.parsed) {
    const bindings = new Map<string, string>();
    for (const imp of parsed.imports) {
      if (imp.isExternal && parsed.file.language === "python") continue;
      if (imp.source === "." && parsed.file.language === "python") {
        // `from . import views` binds each name to a sibling module.
        const dir = parsed.file.path.includes("/")
          ? parsed.file.path.slice(0, parsed.file.path.lastIndexOf("/"))
          : "";
        for (const name of imp.names) {
          const resolvedFile = tryBase(dir ? `${dir}/${name}` : name, allFiles);
          if (resolvedFile) bindings.set(name, resolvedFile);
        }
        continue;
      }
      const resolvedFile = resolveModule(imp.source, parsed.file.path, allFiles, aliasesFor(parsed.file.path));
      if (!resolvedFile) continue;
      for (const name of imp.names) {
        bindings.set(name, resolvedFile);
      }
    }
    if (bindings.size) result.set(parsed.file.path, bindings);
  }
  return result;
}

/** Local JS/TS import binding → exported symbol, needed for aliased imports. */
export function buildImportedSymbolBindings(
  stage1: Stage1Output,
  aliasesFor: (fromFile: string) => AliasMapping[] = () => [],
): Map<string, Map<string, string>> {
  const result = new Map<string, Map<string, string>>();
  const allFiles = new Set(stage1.parsed.map((parsed) => parsed.file.path));
  const parsedByPath = new Map(stage1.parsed.map((parsed) => [parsed.file.path, parsed] as const));
  for (const parsed of stage1.parsed) {
    if (parsed.file.language === "python") continue;
    const symbols = new Map<string, string>();
    for (const imp of parsed.imports) {
      for (const binding of imp.jsBindings ?? []) {
        if (binding.imported !== "*" && binding.imported !== "default") {
          symbols.set(binding.local, binding.imported);
          continue;
        }
        if (binding.imported !== "default") continue;

        const sourcePath = resolveModule(imp.source, parsed.file.path, allFiles, aliasesFor(parsed.file.path));
        const source = sourcePath ? parsedByPath.get(sourcePath) : undefined;
        const defaultExport = source?.exports.find((candidate) => candidate.kind === "default");
        if (!source || !defaultExport) continue;
        // A named `export default function actualName()` keeps its declaration
        // name in the function index. Anonymous default functions are named
        // `default` by the syntax extractor. Only bind when the source line
        // identifies exactly one exported function.
        const candidates = source.functions.filter((fn) => fn.isExported && (
          fn.name === "default" || fn.span.start === defaultExport.line
        ));
        if (candidates.length === 1) symbols.set(binding.local, candidates[0]!.name);
      }
    }
    if (symbols.size) result.set(parsed.file.path, symbols);
  }
  return result;
}

// ─── Resolution helpers ───────────────────────────────────────────────────────

/**
 * Resolves a referenced name to a function node ID, preferring a definition in
 * the same file. Cross-file matches are only accepted when unambiguous, so a
 * common name like `handle` does not wire up an arbitrary unrelated function.
 */
/**
 * Resolves a referenced name to a function node ID, using import bindings first
 * so cross-file calls are unambiguous. When file A imports `foo` from file B
 * and calls `foo()`, we resolve to B's `foo` — not any other file's function
 * that happens to share the name.
 */
export function resolveFunction(
  index: Map<string, { id: string; filePath: string }[]>,
  name: string,
  fromFile: string,
  importBindings?: Map<string, Map<string, string>>,
  importedSymbolBindings?: Map<string, Map<string, string>>,
): string | null {
  const lastSegment = name.split(".").pop() ?? name;

  // Namespace-style imports (`const site = require('./site')` or
  // `import * as site from './site'`) carry the source file on the object
  // binding. Resolve `site.index` against that file before considering global
  // name matches, which avoids ambiguity in large repositories and test suites.
  if (importBindings && name.includes(".")) {
    const [objectName = ""] = name.split(".");
    const bindings = importBindings.get(fromFile);
    const sourceFile = bindings?.get(objectName);
    if (sourceFile) {
      const match = index.get(lastSegment)?.find((candidate) => candidate.filePath === sourceFile);
      if (match) return match.id;
    }
    // Member calls without a proven imported namespace are not safely
    // attributable from syntax alone (`logger.save()` may be unrelated to a
    // local or globally unique `save`).
    return null;
  }

  // 1. If this name is imported from a specific file, resolve there directly.
  if (importBindings) {
    const bindings = importBindings.get(fromFile);
    if (bindings && !name.includes(".")) {
      const sourceFile = bindings.get(name);
      if (sourceFile) {
        const importedName = importedSymbolBindings?.get(fromFile)?.get(name) ?? lastSegment;
        const candidates = index.get(importedName);
        const match = candidates?.find((c) => c.filePath === sourceFile);
        if (match) return match.id;
      }
    }
  }

  // 2. Same-file first (local definition that shadows the import).
  const candidates = index.get(lastSegment);
  if (!candidates?.length) return null;
  const sameFile = candidates.filter((c) => c.filePath === fromFile);
  if (sameFile[0]) return sameFile[0].id;

  // 3. Cross-file only if unambiguous (no import binding, single global match).
  if (candidates.length === 1) return candidates[0]?.id ?? null;
  return null;
}
