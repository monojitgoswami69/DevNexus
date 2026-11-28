import type { WorkingNode } from "../types";
import type { NodeRelation } from "../../../../shared/graph-types";

// ─── Edge application ─────────────────────────────────────────────────────────

/**
 * Writes each edge into both endpoints: `A -> B` becomes a dependency on A and
 * a dependent on B. Building both sides from one list is what keeps the two
 * arrays consistent, which Stage 3 then verifies.
 */
export function applyEdges(
  byId: Map<string, WorkingNode>,
  edges: { from: string; to: string; relationship: string }[],
): void {
  const seen = new Set<string>();

  for (const edge of edges) {
    const key = `${edge.from}|${edge.to}|${edge.relationship}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const fromNode = byId.get(edge.from);
    const toNode = byId.get(edge.to);
    if (!fromNode || !toNode) continue; // never emit an edge to a missing node

    const toRel: NodeRelation = {
      id: toNode.node.id,
      name: toNode.node.name,
      type: toNode.node.type,
      relationship: edge.relationship,
    };
    const fromRel: NodeRelation = {
      id: fromNode.node.id,
      name: fromNode.node.name,
      type: fromNode.node.type,
      relationship: edge.relationship,
    };

    fromNode.node.direct_dependencies.push(toRel);
    toNode.node.direct_dependents.push(fromRel);
  }
}
