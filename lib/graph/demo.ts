import { parseGraphData } from '../graphValidation';
import { _demoStore } from './demoNodes';
import type { GraphData, GraphEdge, GraphNode } from './types';

const _demoEdges: GraphEdge[] = [
  { id: 'e1', source: 'srv-1', target: 'api-1', label: 'HANDLES' },
  { id: 'e2', source: 'srv-1', target: 'api-2', label: 'HANDLES' },
  { id: 'e3', source: 'srv-1', target: 'api-3', label: 'HANDLES' },
  { id: 'e4', source: 'srv-1', target: 'api-4', label: 'HANDLES' },
  { id: 'e5', source: 'api-2', target: 'fn-1', label: 'HANDLES' },
  { id: 'e6', source: 'api-3', target: 'fn-6', label: 'HANDLES' },
  { id: 'e7', source: 'api-1', target: 'fn-2', label: 'HANDLES' },
  { id: 'e8', source: 'api-4', target: 'fn-8', label: 'HANDLES' },
  { id: 'e9', source: 'cls-1', target: 'fn-1', label: 'HAS_METHOD' },
  { id: 'e10', source: 'srv-2', target: 'fn-1', label: 'CALLS' },
  { id: 'e11', source: 'srv-2', target: 'fn-5', label: 'CALLS' },
  { id: 'e12', source: 'fn-1', target: 'fn-5', label: 'CALLS' },
  { id: 'e13', source: 'fn-6', target: 'fn-7', label: 'CALLS' },
  { id: 'e14', source: 'fn-7', target: 'db-3', label: 'WRITES_TO' },
  { id: 'e15', source: 'fn-7', target: 'pkg-5', label: 'USES' },
  { id: 'e16', source: 'fn-5', target: 'db-1', label: 'READS_FROM' },
  { id: 'e17', source: 'fn-5', target: 'pkg-1', label: 'USES' },
  { id: 'e18', source: 'fn-10', target: 'db-4', label: 'WRITES_TO' },
  { id: 'e19', source: 'cls-2', target: 'fn-2', label: 'HAS_METHOD' },
  { id: 'e20', source: 'srv-3', target: 'fn-2', label: 'CALLS' },
  { id: 'e21', source: 'fn-2', target: 'fn-4', label: 'CALLS' },
  { id: 'e22', source: 'fn-2', target: 'fn-3', label: 'CALLS' },
  { id: 'e23', source: 'fn-4', target: 'db-2', label: 'WRITES_TO' },
  { id: 'e24', source: 'fn-4', target: 'pkg-2', label: 'USES' },
  { id: 'e25', source: 'cls-3', target: 'fn-8', label: 'HAS_METHOD' },
  { id: 'e26', source: 'srv-5', target: 'fn-8', label: 'CALLS' },
  { id: 'e27', source: 'fn-8', target: 'db-5', label: 'WRITES_TO' },
  { id: 'e28', source: 'fn-8', target: 'pkg-3', label: 'USES' },
  { id: 'e29', source: 'srv-4', target: 'fn-9', label: 'CALLS' },
  { id: 'e30', source: 'cls-4', target: 'fn-9', label: 'HAS_METHOD' },
  { id: 'e31', source: 'fn-9', target: 'db-6', label: 'READS_FROM' },
  { id: 'e32', source: 'fn-9', target: 'pkg-4', label: 'USES' },
];

const _demoExpansionEdges: GraphEdge[] = [
  { id: 'e33', source: 'srv-1', target: 'api-5', label: 'HANDLES' },
  { id: 'e34', source: 'srv-1', target: 'api-6', label: 'HANDLES' },
  { id: 'e35', source: 'srv-1', target: 'api-7', label: 'HANDLES' },
  { id: 'e36', source: 'srv-1', target: 'api-8', label: 'HANDLES' },
  { id: 'e37', source: 'api-5', target: 'fn-11', label: 'HANDLES' },
  { id: 'e38', source: 'api-6', target: 'fn-12', label: 'HANDLES' },
  { id: 'e39', source: 'api-7', target: 'fn-13', label: 'HANDLES' },
  { id: 'e40', source: 'api-8', target: 'fn-15', label: 'HANDLES' },
  { id: 'e41', source: 'cls-5', target: 'fn-11', label: 'HAS_METHOD' },
  { id: 'e42', source: 'cls-5', target: 'fn-12', label: 'HAS_METHOD' },
  { id: 'e43', source: 'cls-6', target: 'fn-13', label: 'HAS_METHOD' },
  { id: 'e44', source: 'cls-6', target: 'fn-14', label: 'HAS_METHOD' },
  { id: 'e45', source: 'cls-7', target: 'fn-15', label: 'HAS_METHOD' },
  { id: 'e46', source: 'srv-6', target: 'fn-11', label: 'CALLS' },
  { id: 'e47', source: 'srv-6', target: 'fn-12', label: 'CALLS' },
  { id: 'e48', source: 'fn-11', target: 'db-7', label: 'READS_FROM' },
  { id: 'e49', source: 'fn-11', target: 'db-8', label: 'READS_FROM' },
  { id: 'e50', source: 'fn-11', target: 'pkg-9', label: 'USES' },
  { id: 'e51', source: 'fn-12', target: 'db-8', label: 'WRITES_TO' },
  { id: 'e52', source: 'fn-12', target: 'fn-16', label: 'CALLS' },
  { id: 'e53', source: 'fn-12', target: 'pkg-9', label: 'USES' },
  { id: 'e54', source: 'fn-13', target: 'fn-14', label: 'CALLS' },
  { id: 'e55', source: 'fn-13', target: 'db-9', label: 'READS_FROM' },
  { id: 'e56', source: 'fn-13', target: 'pkg-7', label: 'USES' },
  { id: 'e57', source: 'fn-14', target: 'pkg-6', label: 'USES' },
  { id: 'e58', source: 'srv-7', target: 'fn-13', label: 'CALLS' },
  { id: 'e59', source: 'srv-7', target: 'fn-14', label: 'CALLS' },
  { id: 'e60', source: 'fn-15', target: 'db-11', label: 'WRITES_TO' },
  { id: 'e61', source: 'fn-15', target: 'fn-16', label: 'CALLS' },
  { id: 'e62', source: 'fn-15', target: 'pkg-9', label: 'USES' },
  { id: 'e63', source: 'fn-16', target: 'db-10', label: 'WRITES_TO' },
  { id: 'e64', source: 'fn-16', target: 'pkg-8', label: 'USES' },
  { id: 'e65', source: 'srv-8', target: 'fn-17', label: 'CALLS' },
  { id: 'e66', source: 'srv-8', target: 'fn-18', label: 'CALLS' },
  { id: 'e67', source: 'fn-17', target: 'db-10', label: 'READS_FROM' },
  { id: 'e68', source: 'fn-17', target: 'fn-18', label: 'CALLS' },
  { id: 'e69', source: 'fn-18', target: 'db-9', label: 'WRITES_TO' },
  { id: 'e70', source: 'fn-18', target: 'pkg-7', label: 'USES' },
];

for (const edge of _demoExpansionEdges) {
  const source = _demoStore[edge.source];
  const target = _demoStore[edge.target];
  if (!source || !target) continue;
  source.direct_dependencies.push({
    id: target.id, name: target.name, type: target.type, relationship: edge.label,
  });
  target.direct_dependents.push({
    id: source.id, name: source.name, type: source.type, relationship: edge.label,
  });
}

const _demoV2Edges: GraphEdge[] = [
  { id: 'e71', source: 'mod-demo-routes', target: 'mod-demo-utils', label: 'IMPORTS' },
  { id: 'e72', source: 'cmp-demo-card', target: 'cmp-demo-button', label: 'RENDERS' },
  { id: 'e73', source: 'doc-demo-readme', target: 'srv-1', label: 'DOCUMENTS' },
  { id: 'e74', source: 'dec-demo-note', target: 'fn-1', label: 'GOVERNS' },
  { id: 'e75', source: 'auth-demo-alex', target: 'mod-demo-utils', label: 'AUTHORED' },
  { id: 'e76', source: 'fn-1', target: 'sub-demo-core', label: 'PART_OF' },
  { id: 'e77', source: 'job-demo-cron', target: 'fn-8', label: 'RUNS' },
  { id: 'e78', source: 'srv-1', target: 'inf-demo-compose', label: 'DEPLOYS' },
  { id: 'e79', source: 'srv-1', target: 'mod-demo-utils', label: 'CONTAINS' },
  { id: 'e80', source: 'srv-1', target: 'mod-demo-routes', label: 'CONTAINS' },
  { id: 'e81', source: 'srv-1', target: 'typ-demo-config', label: 'CONTAINS' },
  { id: 'e82', source: 'srv-1', target: 'cmp-demo-card', label: 'CONTAINS' },
  { id: 'e83', source: 'srv-1', target: 'cmp-demo-button', label: 'CONTAINS' },
  { id: 'e84', source: 'srv-1', target: 'doc-demo-readme', label: 'CONTAINS' },
  { id: 'e85', source: 'srv-1', target: 'dec-demo-note', label: 'CONTAINS' },
  { id: 'e86', source: 'srv-1', target: 'ass-demo-logo', label: 'CONTAINS' },
  { id: 'e87', source: 'srv-1', target: 'auth-demo-alex', label: 'CONTAINS' },
  { id: 'e88', source: 'srv-1', target: 'sub-demo-core', label: 'CONTAINS' },
  { id: 'e89', source: 'srv-1', target: 'job-demo-cron', label: 'CONTAINS' },
  { id: 'e90', source: 'srv-1', target: 'inf-demo-compose', label: 'CONTAINS' },
  { id: 'e91', source: 'srv-1', target: 'wrk-demo-api', label: 'CONTAINS' },
];
export const _allDemoEdges: GraphEdge[] = [..._demoEdges, ..._demoExpansionEdges, ..._demoV2Edges];

// The explicit edge array is the canonical demo topology. The normalizer
// rebuilds both relationship directions from it, so stale hand-written
// metadata cannot introduce reverse or duplicate demo relationships.
const normalizedDemo = parseGraphData({
  nodes: Object.values(_demoStore),
  edges: _allDemoEdges,
});
for (const node of normalizedDemo.nodes) _demoStore[node.id] = node;
_allDemoEdges.splice(0, _allDemoEdges.length, ...normalizedDemo.edges);
export const initialGraphNodes: GraphNode[] = Object.values(_demoStore);

export const initialGraphData: GraphData = {
  nodes: initialGraphNodes,
  edges: _allDemoEdges,
};

export function getDemoGraphData(): GraphData {
  return structuredClone(initialGraphData);
}
