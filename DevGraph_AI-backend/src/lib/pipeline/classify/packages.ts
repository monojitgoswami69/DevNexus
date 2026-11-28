import { resolvePythonModule } from "./python-module";
import type { Stage2Input } from "./types";
import { parseManifest } from '../package-manifest';
import type { FileParseResult, RawImport } from "../types";
import type { Stage1Output } from "@/lib/pipeline/stage1-ast";

// ─── Packages ─────────────────────────────────────────────────────────────────

interface PackageInfo { name: string; version: string; registry: string }

export function externalImport(imp: RawImport, parsed: FileParseResult, files: Set<string>) {
  if (!imp.isExternal) return null;
  const registry = parsed.file.language === "python" ? "pip" : "npm";
  const name = registry === "pip" ? imp.source.split(".")[0] : imp.source.startsWith("@")
    ? imp.source.split("/").slice(0, 2).join("/")
    : imp.source.split("/")[0];
  if (!name || isStdlib(name)) return null;
  if (registry === "pip" && (resolvePythonModule(imp.source, parsed.file.path, files) ||
    resolvePythonModule(name, parsed.file.path, files))) return null;
  return { name, registry };
}

export function packageKey(name: string, registry: string) {
  return `${registry}:${registry === "pip" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name}`;
}

export function collectPackages(input: Stage2Input, stage1: Stage1Output): PackageInfo[] {
  const out: PackageInfo[] = [];
  const seen = new Set<string>();

  if (input.packageJson) {
    try {
      const pkg = parseManifest(input.packageJson);
      for (const [name, version] of Object.entries({
        ...(pkg.dependencies ?? {}),
        ...(pkg.devDependencies ?? {}),
      })) {
        if (seen.has(packageKey(name, "npm"))) continue;
        seen.add(packageKey(name, "npm"));
        out.push({ name, version: String(version), registry: "npm" });
      }
    } catch { console.warn('MANIFEST_INVALID: declared dependencies unavailable'); }
  }

  if (input.requirementsTxt) {
    for (const line of input.requirementsTxt.split("\n")) {
      const stripped = line.trim();
      if (!stripped || stripped.startsWith("#") || stripped.startsWith("-")) continue;
      const m = stripped.match(/^([A-Za-z0-9._-]+)\s*(?:\[[^\]]*\])?\s*([=<>!~]=?\s*[\w.*+!-]+)?/);
      if (!m) continue;
      const name = m[1];
      if (!name) continue;
      if (seen.has(packageKey(name, "pip"))) continue;
      seen.add(packageKey(name, "pip"));
      // Version is only reported when pinned; otherwise it is unspecified.
      const version = m[2]?.replace(/^[=<>!~\s]+/, "").trim() || "unspecified";
      out.push({ name, version, registry: "pip" });
    }
  }

  if (input.pyprojectToml) {
    // [project] dependencies = ["fastapi==0.110.0", ...] and poetry tables.
    const re = /^\s*["']?([A-Za-z0-9._-]+)["']?\s*(?:=\s*["']([^"']+)["']|[=<>~!]{1,2}\s*([\w.*+!-]+))/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input.pyprojectToml)) !== null) {
      const name = m[1];
      if (!name) continue;
      if (seen.has(packageKey(name, "pip")) || RESERVED_TOML_KEYS.has(name.toLowerCase())) continue;
      seen.add(packageKey(name, "pip"));
      out.push({ name, version: (m[2] ?? m[3] ?? "unspecified").trim(), registry: "pip" });
    }
  }

  // Imported-but-undeclared externals still exist as real dependencies.
  const files = new Set(input.tree);
  for (const parsed of stage1.parsed) {
    for (const imp of parsed.imports) {
      const external = externalImport(imp, parsed, files);
      if (!external) continue;
      const key = packageKey(external.name, external.registry);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...external, version: "unspecified" });
    }
  }

  return out;
}

const RESERVED_TOML_KEYS = new Set([
  "name", "version", "description", "readme", "license", "authors", "requires-python",
  "build-backend", "requires", "python", "homepage", "repository", "documentation",
]);

/** Standard-library roots that are not external packages. */
const STDLIB = new Set([
  // Node
  "fs", "path", "http", "https", "crypto", "os", "util", "events", "stream", "url",
  "zlib", "child_process", "cluster", "net", "dns", "tls", "buffer", "assert",
  "querystring", "readline", "worker_threads", "perf_hooks", "timers", "v8", "vm",
  // Python
  "os", "sys", "json", "typing", "datetime", "asyncio", "logging", "re", "math",
  "collections", "functools", "itertools", "pathlib", "dataclasses", "enum", "uuid",
  "abc", "io", "time", "random", "hashlib", "base64", "secrets", "subprocess",
  "contextlib", "traceback", "warnings", "copy", "decimal", "string", "unittest",
]);

function isStdlib(root: string): boolean {
  return STDLIB.has(root) || root.startsWith("node:");
}
