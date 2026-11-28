import type { ClassifierContext } from "./context";
import { applyEdges } from "./edges";
import { subsystemId } from "./identity";
import type { FrameworkTag } from "@/lib/pipeline/types";

export function classifySubsystems(ctx: ClassifierContext) {
  const { truncations, repoFramework, working, byId, add, edges } = ctx;
  // ── Apply edges symmetrically ───────────────────────────────────────────────
  applyEdges(byId, edges);

  // ── Subsystems (deterministic label-propagation communities) ───────────────
  if (working.length >= ctx.limits.minSubsystemNodes) {
    const partOfEdges: { from: string; to: string; relationship: string }[] = [];
    const COUPLING = new Set(["CALLS", "IMPORTS", "HANDLES", "RENDERS", "HAS_METHOD", "READS_FROM", "WRITES_TO", "EXTENDS", "RUNS"]);
    const adjacency = new Map<string, Set<string>>();
    for (const wn of working) adjacency.set(wn.node.id, new Set());
    for (const wn of working) {
      for (const rel of wn.node.direct_dependencies) {
        if (!COUPLING.has(rel.relationship) || rel.id === wn.node.id) continue;
        adjacency.get(wn.node.id)?.add(rel.id);
        adjacency.get(rel.id)?.add(wn.node.id);
      }
    }
    const ids = working.map((w) => w.node.id);
    const labels = new Map<string, number>();
    ids.forEach((id, i) => labels.set(id, i));
    const counts = new Map<number, number>();
    for (let round = 0; round < 20; round++) {
      let changed = false;
      for (const id of ids) {
        counts.clear();
        for (const nb of adjacency.get(id) ?? []) {
          const label = labels.get(nb) ?? -1;
          if (label < 0) continue;
          counts.set(label, (counts.get(label) ?? 0) + 1);
        }
        if (!counts.size) continue;
        // Deterministic tie-break: smallest label among the most frequent.
        let bestLabel = labels.get(id)!;
        let bestCount = 0;
        for (const label of [...counts.keys()].sort((a, b) => a - b)) {
          const c = counts.get(label)!;
          if (c > bestCount) { bestCount = c; bestLabel = label; }
        }
        if (bestCount > 0 && bestLabel !== labels.get(id)) {
          labels.set(id, bestLabel);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const groups = new Map<number, string[]>();
    for (const id of ids) {
      const label = labels.get(id)!;
      const group = groups.get(label);
      if (group) group.push(id);
      else groups.set(label, [id]);
    }
    const candidates = [...groups.values()]
      .filter((g) => g.length >= 4)
      .sort((a, b) => b.length - a.length)
      .slice(0, ctx.limits.maxSubsystems);
    candidates.forEach((members, index) => {
      const sid = subsystemId(index);
      if (byId.has(sid)) return;
      // Label: the most common two-level directory prefix among members.
      const dirCounts = new Map<string, number>();
      for (const mid of members) {
        const fp = byId.get(mid)?.node.file_path;
        if (!fp) continue;
        const dir = fp.split("/").slice(0, 2).join("/") || "/";
        dirCounts.set(dir, (dirCounts.get(dir) ?? 0) + 1);
      }
      let label = `Subsystem ${index + 1}`;
      let bestDirCount = 0;
      for (const [dir, count] of dirCounts) {
        if (count > bestDirCount) { bestDirCount = count; label = dir; }
      }
      add({
        node: {
          id: sid,
          name: label,
          type: "Subsystem",
          file_path: null,
          line_range: null,
          ai_analysis: "",
          commit_history: [],
          direct_dependents: [],
          direct_dependencies: [],
          label,
          memberCount: members.length,
        },
        sourceFile: null,
        framework: repoFramework.framework as FrameworkTag,
        sourceExcerpt: "",
      });
      if (members.length > ctx.limits.maxSubsystemMembers) {
        truncations.push({
          what: "subsystem members",
          limit: ctx.limits.maxSubsystemMembers,
          actual: members.length,
          detail: `Subsystem '${label}' has ${members.length} members; only ${ctx.limits.maxSubsystemMembers} PART_OF edges were attached.`,
        });
      }
      for (const mid of members.slice(0, ctx.limits.maxSubsystemMembers)) {
        partOfEdges.push({ from: mid, to: sid, relationship: "PART_OF" });
      }
    });
    applyEdges(byId, partOfEdges);

    // Subsystems survive the node cap: they are the navigation layer for the
    // largest graphs, so they are placed at the front of the insertion order.
    const subsystemNodes = working.filter((w) => w.node.type === "Subsystem");
    for (const sn of subsystemNodes) {
      const idx = working.indexOf(sn);
      if (idx > -1) {
        working.splice(idx, 1);
        working.unshift(sn);
      }
    }
  }
}
