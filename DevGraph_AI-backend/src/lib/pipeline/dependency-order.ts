/**
 * Dependency ordering for Stage 5.
 *
 * A strict "analyse leaves first" rule has no valid starting point when the
 * graph contains a true cycle (mutual recursion, or a Class and its methods
 * referencing each other). This module resolves that by condensing the graph
 * into its strongly-connected components with Tarjan's algorithm: the
 * condensation is a DAG by construction, so a topological order always exists.
 *
 * Nodes inside a cycle are analysed together as one group, using each other's
 * source rather than each other's (not yet existing) analysis.
 */

import type { WorkingNode } from "@/lib/pipeline/types";

export interface DependencyGroup {
  /** Node IDs analysed together. Length > 1 means this group is a real cycle. */
  members: string[];
  isCycle: boolean;
  /** Depth in the condensation DAG; 0 = pure leaf. */
  level: number;
}

export interface OrderingResult {
  /** Leaf-first order: every group appears after all groups it depends on. */
  groups: DependencyGroup[];
  cycles: { size: number; members: string[] }[];
  levels: number;
}

/**
 * Builds the analysis order.
 *
 * Edge direction: A depends on B means B must be analysed before A. We follow
 * `direct_dependencies` as the outgoing edge, so a node with no outgoing edges
 * is a leaf and gets analysed first.
 */
export function computeAnalysisOrder(nodes: WorkingNode[]): OrderingResult {
  const ids = nodes.map((n) => n.node.id);
  const idSet = new Set(ids);

  // Adjacency: node -> the nodes it depends on (must come first).
  const adjacency = new Map<string, string[]>();
  for (const wn of nodes) {
    const deps = wn.node.direct_dependencies
      .map((d) => d.id)
      .filter((id) => idSet.has(id) && id !== wn.node.id);
    adjacency.set(wn.node.id, [...new Set(deps)]);
  }

  const { components, componentOf } = tarjanSCC(ids, adjacency);

  // ── Condensation DAG ────────────────────────────────────────────────────────
  const componentDeps = new Map<number, Set<number>>();
  for (let i = 0; i < components.length; i++) componentDeps.set(i, new Set());

  for (const [from, tos] of adjacency) {
    const fromComp = componentOf.get(from)!;
    for (const to of tos) {
      const toComp = componentOf.get(to)!;
      if (fromComp !== toComp) componentDeps.get(fromComp)!.add(toComp);
    }
  }

  // ── Topological order over the condensation (Kahn, leaf-first) ──────────────
  const indegree = new Map<number, number>();
  for (let i = 0; i < components.length; i++) indegree.set(i, 0);
  // A component's "dependency count" is how many components it waits on.
  for (const [comp, deps] of componentDeps) indegree.set(comp, deps.size);

  // Reverse index: which components are unblocked when this one completes.
  const dependents = new Map<number, number[]>();
  for (let i = 0; i < components.length; i++) dependents.set(i, []);
  for (const [comp, deps] of componentDeps) {
    for (const dep of deps) dependents.get(dep)!.push(comp);
  }

  const queue: number[] = [];
  for (const [comp, deg] of indegree) if (deg === 0) queue.push(comp);

  const levelOf = new Map<number, number>();
  for (const comp of queue) levelOf.set(comp, 0);

  const ordered: number[] = [];
  while (queue.length) {
    const comp = queue.shift()!;
    ordered.push(comp);
    const level = levelOf.get(comp) ?? 0;

    for (const dependent of dependents.get(comp)!) {
      levelOf.set(dependent, Math.max(levelOf.get(dependent) ?? 0, level + 1));
      const remaining = (indegree.get(dependent) ?? 1) - 1;
      indegree.set(dependent, remaining);
      if (remaining === 0) queue.push(dependent);
    }
  }

  // Any component not emitted would indicate a cycle survived condensation,
  // which cannot happen — but append defensively rather than dropping nodes.
  if (ordered.length < components.length) {
    for (let i = 0; i < components.length; i++) {
      if (!ordered.includes(i)) ordered.push(i);
    }
  }

  const groups: DependencyGroup[] = ordered.map((comp) => {
    const members = components[comp];
    if (!members) throw new Error("Missing ordered component");
    const selfLoop = members.length === 1 && members[0] !== undefined && (adjacency.get(members[0]) ?? []).includes(members[0]);
    return {
      members,
      isCycle: members.length > 1 || selfLoop,
      level: levelOf.get(comp) ?? 0,
    };
  });

  const cycles = groups
    .filter((g) => g.isCycle)
    .map((g) => ({ size: g.members.length, members: g.members }));

  const levels = groups.reduce((max, g) => Math.max(max, g.level), 0) + 1;

  return { groups, cycles, levels };
}

/**
 * Tarjan's strongly-connected components, iterative to avoid stack overflow on
 * deep graphs. Components are returned in reverse topological order, which we
 * do not rely on — Kahn's algorithm above establishes the order explicitly.
 */
function tarjanSCC(
  ids: string[],
  adjacency: Map<string, string[]>,
): { components: string[][]; componentOf: Map<string, number> } {
  const index = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  const componentOf = new Map<string, number>();

  let counter = 0;

  for (const root of ids) {
    if (index.has(root)) continue;

    // Explicit DFS frame: [node, next-neighbour-index]
    const frames: { node: string; edgeIndex: number }[] = [{ node: root, edgeIndex: 0 }];
    index.set(root, counter);
    lowlink.set(root, counter);
    counter++;
    stack.push(root);
    onStack.add(root);

    while (frames.length) {
      const frame = frames[frames.length - 1]!; // while loop requires a nonempty stack
      const neighbours = adjacency.get(frame.node) ?? [];

      if (frame.edgeIndex < neighbours.length) {
        const next = neighbours[frame.edgeIndex++]!; // index checked against length above

        if (!index.has(next)) {
          index.set(next, counter);
          lowlink.set(next, counter);
          counter++;
          stack.push(next);
          onStack.add(next);
          frames.push({ node: next, edgeIndex: 0 });
        } else if (onStack.has(next)) {
          lowlink.set(frame.node, Math.min(lowlink.get(frame.node)!, index.get(next)!));
        }
        continue;
      }

      // All neighbours explored — close this frame.
      frames.pop();

      const parentFrame = frames.at(-1);
      if (parentFrame) {
        const parent = parentFrame.node;
        lowlink.set(parent, Math.min(lowlink.get(parent)!, lowlink.get(frame.node)!));
      }

      if (lowlink.get(frame.node) === index.get(frame.node)) {
        const component: string[] = [];
        while (true) {
          const member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
          if (member === frame.node) break;
        }
        for (const member of component) componentOf.set(member, components.length);
        components.push(component);
      }
    }
  }

  return { components, componentOf };
}
