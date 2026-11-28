import { nodeStore } from './selectors';
import type { GraphNode, GraphEdge, EdgeType } from './types';

/** Derives GraphEdge[] from nodes' direct_dependencies arrays. */
export function deriveGraphEdges(nodes: GraphNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  let id = 0;

  for (const node of nodes) {
    for (const dep of node.direct_dependencies) {
      const key = `${node.id}|${dep.id}|${dep.relationship}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        id: `e${++id}`,
        source: node.id,
        target: dep.id,
        label: (dep.relationship as EdgeType) || 'CALLS',
      });
    }
  }
  return edges;
}
// --- QUERY & TRAVERSAL HELPERS ---

export function localFuzzySearch(query: string): GraphNode | null {
  const q = query.toLowerCase().trim();
  if (!q) return null;

  const nodes = Object.values(nodeStore) as GraphNode[];

  // 1. Exact name match
  const exact = nodes.find(n => n.name.toLowerCase() === q);
  if (exact) return exact;

  // 2. Partial name/file_path containment
  const partial = nodes.find(
    n => n.name.toLowerCase().includes(q) ||
         (n.file_path && n.file_path.toLowerCase().includes(q))
  );
  if (partial) return partial;

  // 3. Scored multi-word fuzzy match: count how many query words appear in node name
  const queryWords = q.split(/[\s\-_./]+/).filter(w => w.length > 2);
  if (queryWords.length > 0) {
    let bestScore = 0;
    let bestNode: GraphNode | null = null;

    for (const node of nodes) {
      const nameLower = node.name.toLowerCase();
      const nameWords = nameLower.split(/[\s\-_./]+/);
      let score = 0;

      for (const qw of queryWords) {
        // Check if query word appears in node name
        if (nameLower.includes(qw)) score += 2;
        // Check if any name word starts with query word
        else if (nameWords.some(nw => nw.startsWith(qw))) score += 1;
      }

      // Bonus: if query mentions a node type keyword, prefer that type
      if (q.includes('service') && node.type === 'Service') score += 1;
      if (q.includes('table') && node.type === 'DBTable') score += 1;
      if (q.includes('endpoint') && node.type === 'APIEndpoint') score += 1;
      if (q.includes('function') && node.type === 'Function') score += 1;
      if (q.includes('class') && node.type === 'Class') score += 1;
      if (q.includes('package') && node.type === 'ExternalPackage') score += 1;

      if (score > bestScore) {
        bestScore = score;
        bestNode = node;
      }
    }

    if (bestNode && bestScore >= 2) return bestNode;
  }

  // 4. No confident match — return null (let semantic search handle it)
  return null;
}

function traverseRelations(nodeId: string, direction: 'direct_dependents' | 'direct_dependencies', maxHops: number): GraphNode[] {
  if (!nodeStore[nodeId]) return [];
  const hops = Number.isFinite(maxHops) ? Math.max(0, Math.floor(maxHops)) : 0;
  if (hops === 0) return [];

  const visited = new Set<string>([nodeId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: nodeId, depth: 0 }];
  const result: GraphNode[] = [];

  for (const current of queue) {
    if (current.depth >= hops) continue;
    const currentNode = nodeStore[current.id];
    if (!currentNode) continue;

    for (const relation of currentNode[direction]) {
      const next = nodeStore[relation.id];
      if (!next || visited.has(next.id)) continue;
      visited.add(next.id);
      result.push(next);
      queue.push({ id: next.id, depth: current.depth + 1 });
    }
  }

  return result;
}

export function getCallers(nodeId: string, maxHops: number = 2): GraphNode[] {
  return traverseRelations(nodeId, 'direct_dependents', maxHops);
}

export function getCallees(nodeId: string, maxHops: number = 2): GraphNode[] {
  return traverseRelations(nodeId, 'direct_dependencies', maxHops);
}
