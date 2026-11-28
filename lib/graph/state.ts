import { parseGraphData } from '../graphValidation';
import { computeAtlasLayout, type GraphLayoutRegion } from './layout';
import { _demoStore } from './demoNodes';
import { _allDemoEdges } from './demo';
import type { GraphData, GraphEdge, GraphNode, NodeStore } from './types';

// --- DYNAMIC GRAPH LOADING ---
// When the pipeline produces real nodes, this replaces the hardcoded demo data.

let _nodeStore: NodeStore = {};
let _edges: GraphEdge[] = [];
let _positions: Record<string, { x: number; y: number }> = {};
let _regions: GraphLayoutRegion[] = [];
let _loaded = false;
/** Bumped on every load/reset — chat payload caching is keyed on it. */
let _graphVersion = 0;
let _demoLayout: ReturnType<typeof computeAtlasLayout> | undefined;

function demoLayout() {
  return _demoLayout ??= computeAtlasLayout(Object.values(_demoStore), _allDemoEdges);
}

/**
 * Loads pipeline output into the graph store, replacing the demo data.
 * Derives edges from direct dependencies and computes the atlas layout.
 */
export function loadGraphData(nodes: GraphNode[], suppliedEdges?: GraphEdge[]): void {
  const graph = suppliedEdges?.length
    ? parseGraphData({ nodes, edges: suppliedEdges })
    : parseGraphData({ nodes });
  activateValidatedGraph(graph);
}

export function activateValidatedGraph(graph: GraphData): void {
  const store: NodeStore = Object.create(null);
  for (const n of graph.nodes) store[n.id] = n;
  const edges = graph.edges;
  const { positions, regions } = computeAtlasLayout(graph.nodes, edges);

  _nodeStore = store;
  _edges = edges;
  _positions = positions;
  _regions = regions;
  _loaded = true;
  _graphVersion++;
}

/** Refresh analysis metadata while keeping established coordinates for the same topology. */
export function refreshValidatedGraph(graph: GraphData, previous: GraphData): boolean {
  const keepsLayout = _loaded && graph.nodes.length === previous.nodes.length &&
    graph.edges.length === previous.edges.length &&
    graph.nodes.every((node, i) => {
      const old = previous.nodes[i];
      return old?.id === node.id && old.type === node.type && old.name === node.name &&
        old.file_path === node.file_path && old.line_range?.start === node.line_range?.start;
    }) &&
    graph.edges.every((edge, i) => {
      const old = previous.edges[i];
      return old?.id === edge.id && old.source === edge.source && old.target === edge.target &&
        old.label === edge.label;
    });
  if (!keepsLayout) {
    activateValidatedGraph(graph);
    return false;
  }
  const store: NodeStore = Object.create(null);
  for (const node of graph.nodes) store[node.id] = node;
  _nodeStore = store;
  _edges = graph.edges;
  _graphVersion++;
  return true;
}

export function resetGraphData(): void {
  _loaded = false;
  _nodeStore = {};
  _edges = [];
  _positions = {};
  _regions = [];
  _graphVersion++;
}

export function isDemoGraphActive(): boolean { return !_loaded; }

export const activeStore = () => _loaded ? _nodeStore : _demoStore;
export const activePositions = () => _loaded ? _positions : demoLayout().positions;
export const activeRegions = () => _loaded ? _regions : demoLayout().regions;
/** Returns dynamic edges when loaded, otherwise the expanded demo edges. Works with Array methods. */
export function getGraphEdges(): GraphEdge[] {
  return _loaded ? _edges : _allDemoEdges;
}
/**
 * Serialized graph payload for chat requests, cached per graph version.
 *
 * Chat used to structuredClone + JSON.stringify the entire active graph on
 * EVERY message; for a 1200-node graph that is multiple megabytes of work per
 * turn. The graph only changes via loadGraphData/resetGraphData, so the
 * serialized form is cached against the version counter and reused.
 */
let _cachedPayloadVersion = -1;
let _cachedPayloadJson: string | null = null;

export function getActiveGraphPayloadJson(): string {
  if (_cachedPayloadVersion === _graphVersion && _cachedPayloadJson !== null) {
    return _cachedPayloadJson;
  }
  const payload = {
    nodes: Object.values(activeStore()),
    edges: [...getGraphEdges()],
  };
  _cachedPayloadJson = JSON.stringify(payload);
  _cachedPayloadVersion = _graphVersion;
  return _cachedPayloadJson;
}
