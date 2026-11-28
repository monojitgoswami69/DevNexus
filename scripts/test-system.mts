import assert from 'node:assert/strict';
import {
  getCallers,
  getCallees,
  getDemoGraphData,
  loadGraphData,
  resetGraphData,
  type FunctionNode,
  type GraphEdge,
} from '../lib/graphStore';
import { GraphValidationError, parseGraphData } from '../lib/graphValidation';

const demo = getDemoGraphData();
assert.equal(demo.nodes.length, 74, 'demo node count changed unexpectedly');
assert.equal(demo.edges.length, 91, 'demo edge count changed unexpectedly');
assert.equal(new Set(demo.edges.map((edge) => `${edge.source}|${edge.target}|${edge.label}`)).size, demo.edges.length);
assert.ok(demo.edges.every((edge) => demo.nodes.some((node) => node.id === edge.source) && demo.nodes.some((node) => node.id === edge.target)));

function functionNode(id: string, name: string): FunctionNode {
  return {
    id,
    name,
    type: 'Function',
    file_path: `${name}.ts`,
    line_range: { start: 1, end: 2 },
    ai_analysis: '',
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [],
    signature: `function ${name}()`,
    visibility: 'public',
    complexity: 1,
    tested_by: [],
  };
}

const chain = [functionNode('a', 'a'), functionNode('b', 'b'), functionNode('c', 'c')];
const edges: GraphEdge[] = [
  { id: 'e1', source: 'a', target: 'b', label: 'CALLS' },
  { id: 'e2', source: 'b', target: 'c', label: 'CALLS' },
];
loadGraphData(chain, edges);
assert.deepEqual(getCallees('a', 1).map((node) => node.id), ['b']);
assert.deepEqual(getCallees('a', 2).map((node) => node.id), ['b', 'c']);
assert.deepEqual(getCallers('c', 2).map((node) => node.id), ['b', 'a']);
assert.deepEqual(getCallees('a', 0), []);
resetGraphData();

assert.throws(
  () => parseGraphData({ nodes: demo.nodes, edges: [{ id: 'bad', source: 'missing', target: demo.nodes[0].id, label: 'CALLS' }] }),
  (error: unknown) => error instanceof GraphValidationError,
);

console.log('System graph checks passed: demo integrity, bounded traversal, and payload validation.');
