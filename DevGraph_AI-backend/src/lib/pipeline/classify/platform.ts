import type { ClassifierContext } from "./context";
import { parseManifest } from '../package-manifest';
import { infraId, workspaceId } from "./identity";
import type { FrameworkTag } from "@/lib/pipeline/types";

export function classifyPlatform(ctx: ClassifierContext) {
  const { input, truncations, repoFramework, byId, add, link, commitsFor, serviceNodeId } = ctx;
  // ── Infra (Docker, compose, Terraform, Kubernetes) ─────────────────────────
  let infraCreated = 0;
  const addInfra = (path: string, name: string, kind: "docker" | "compose" | "terraform" | "k8s", resources: string[]): void => {
    if (infraCreated >= ctx.limits.maxInfra) return;
    const id = infraId(path, name);
    if (byId.has(id)) return;
    add({
      node: {
        id,
        name,
        type: "Infra",
        file_path: path,
        line_range: null,
        ai_analysis: "",
        commit_history: commitsFor(path),
        direct_dependents: [],
        direct_dependencies: [],
        infraKind: kind,
        resources: resources.slice(0, 20),
      },
      sourceFile: path,
      framework: repoFramework.framework as FrameworkTag,
      sourceExcerpt: "",
    });
    link(serviceNodeId, id, "DEPLOYS");
    infraCreated++;
  };
  for (const path of input.tree) {
    if (infraCreated >= ctx.limits.maxInfra) {
      truncations.push({
        what: "infra",
        limit: ctx.limits.maxInfra,
        actual: infraCreated + 1,
        detail: `Only the first ${ctx.limits.maxInfra} infra resources became Infra nodes.`,
      });
      break;
    }
    const base = path.split("/").pop() ?? path;
    if (/^Dockerfile(\..+)?$/i.test(base)) {
      addInfra(path, base, "docker", ["image"]);
    } else if (/\.tf$/i.test(base)) {
      const content = input.allFiles[path] ?? "";
      const resources = [...content.matchAll(/^resource\s+"([\w-]+)"\s+"([\w-]+)"/gm)].map((m) => `${m[1]}.${m[2]}`);
      if (resources.length) {
        for (const r of resources) addInfra(path, r, "terraform", [r.split(".")[0] ?? r]);
      } else {
        addInfra(path, base, "terraform", []);
      }
    } else if (/docker-compose[^/]*\.ya?ml$/i.test(base) || /^compose\.ya?ml$/i.test(base)) {
      const content = input.allFiles[path] ?? "";
      const RESERVED_TOP = new Set(["services", "version", "volumes", "networks", "configs", "secrets", "x-custom"]);
      const services = [...content.matchAll(/^ {2}([A-Za-z0-9_-]+):\s*$/gm)]
        .flatMap((m) => m[1] ? [m[1]] : [])
        .filter((s) => !RESERVED_TOP.has(s) && !s.startsWith("x-"));
      if (services.length) {
        for (const s of services) addInfra(path, s, "compose", ["service"]);
      } else {
        addInfra(path, base, "compose", []);
      }
    } else if (/\.ya?ml$/i.test(base)) {
      const content = input.allFiles[path];
      if (!content) continue;
      if (!/^apiVersion:/m.test(content)) continue;
      const kinds = [...content.matchAll(/^kind:\s*(\w+)/gm)].flatMap((m) => m[1] ? [m[1]] : []);
      if (kinds.length) addInfra(path, base, "k8s", [...new Set(kinds)]);
    }
  }

  // ── Workspaces (internal monorepo packages) ────────────────────────────────
  let rootPkgJson: ReturnType<typeof parseManifest> | null = null;
  try { rootPkgJson = input.packageJson ? parseManifest(input.packageJson) : null; }
  catch { console.warn('MANIFEST_INVALID: root workspace declaration unavailable'); }
  const hasWorkspaces = Boolean(rootPkgJson?.workspaces)
    || "pnpm-workspace.yaml" in input.allFiles
    || (input.allFiles["Cargo.toml"]?.includes("[workspace]") ?? false)
    || "go.work" in input.allFiles;
  if (hasWorkspaces) {
    const memberPaths = Object.keys(input.allFiles)
      .filter((p) => p.includes("/") && /(?:^|\/)package\.json$/i.test(p))
      .slice(0, ctx.limits.maxWorkspaces);
    interface MemberInfo { id: string; deps: Record<string, string>; }
    const members = new Map<string, MemberInfo>();
    let workspacesCreated = 0;
    for (const mp of memberPaths) {
      if (workspacesCreated >= ctx.limits.maxWorkspaces) break;
      try {
        const content = input.allFiles[mp];
        if (content === undefined) continue;
        const pkg = parseManifest(content);
        const dir = mp.slice(0, mp.lastIndexOf("/"));
        const name = pkg.name ?? dir;
        const id = workspaceId(name);
        if (byId.has(id) || members.has(name)) continue;
        members.set(name, { id, deps: pkg.dependencies ?? {} });
        add({
          node: {
            id,
            name,
            type: "Package",
            file_path: mp,
            line_range: { start: 1, end: content.split("\n").length },
            ai_analysis: "",
            commit_history: commitsFor(mp),
            direct_dependents: [],
            direct_dependencies: [],
            manager: "npm",
            version: pkg.version ?? "unspecified",
          },
          sourceFile: mp,
          framework: repoFramework.framework as FrameworkTag,
          sourceExcerpt: "",
        });
        link(serviceNodeId, id, "CONTAINS");
        workspacesCreated++;
      } catch { console.warn(`MANIFEST_INVALID: skipping workspace manifest ${mp}`); }
    }
    for (const [name, member] of members) {
      for (const [other, otherMember] of members) {
        if (other === name) continue;
        if (member.deps[other] !== undefined) link(member.id, otherMember.id, "DEPENDS_ON");
      }
    }
  }
}
