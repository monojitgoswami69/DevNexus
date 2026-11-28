import { createHash } from "node:crypto";


// ─── ID generation ────────────────────────────────────────────────────────────

/**
 * IDs are file-scoped and deterministic, which is what makes them unique.
 * The previous implementation keyed on bare entity name, so two files each
 * defining `handler` collided.
 */
export function slug(input: string): string {
  const normalized = input
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "x";
  if (normalized.length <= 180) return normalized;
  const suffix = createHash("sha256").update(normalized).digest("hex").slice(0, 20);
  return `${normalized.slice(0, 150)}-${suffix}`;
}

/** Short stable hash, so long paths do not produce unwieldy IDs. */
function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 6);
}

export function functionId(filePath: string, className: string | null, name: string): string {
  const scope = className ? `${className}.${name}` : name;
  return `fn-${slug(scope)}-${shortHash(filePath)}`;
}

export function classId(filePath: string, name: string): string {
  return `cls-${slug(name)}-${shortHash(filePath)}`;
}

export function endpointId(method: string, routePath: string, filePath: string): string {
  return `api-${method.toLowerCase()}-${slug(routePath)}-${shortHash(filePath)}`;
}

export function tableId(tableName: string): string {
  // Tables are repo-global: the same table referenced from two files is one node.
  return `db-${slug(tableName)}`;
}

export function packageId(name: string): string {
  return `pkg-${slug(name)}`;
}

export function moduleId(filePath: string): string {
  const base = (filePath.split("/").pop() ?? filePath).replace(/\.[^.]*$/, "");
  return `mod-${slug(base)}-${shortHash(filePath)}`;
}

export function typeId(filePath: string, name: string): string {
  return `typ-${slug(name)}-${shortHash(filePath)}`;
}

export function componentId(filePath: string, name: string): string {
  return `cmp-${slug(name)}-${shortHash(filePath)}`;
}

export function docId(filePath: string): string {
  const base = filePath.split("/").pop() ?? filePath;
  return `doc-${slug(base)}-${shortHash(filePath)}`;
}

export function assetId(filePath: string): string {
  const base = filePath.split("/").pop() ?? filePath;
  return `ass-${slug(base)}-${shortHash(filePath)}`;
}

export function decisionId(filePath: string, line: number): string {
  const base = filePath.split("/").pop() ?? filePath;
  return `dec-${slug(base)}-${line}-${shortHash(filePath)}`;
}

export function authorId(name: string): string {
  return `auth-${slug(name)}`;
}

export function subsystemId(index: number): string {
  return `sub-${index + 1}`;
}

export function jobId(filePath: string, name: string): string {
  return `job-${slug(name)}-${shortHash(filePath)}`;
}

export function infraId(filePath: string, name: string): string {
  return `inf-${slug(name)}-${shortHash(filePath)}`;
}

export function workspaceId(name: string): string {
  return `wrk-${slug(name)}`;
}
