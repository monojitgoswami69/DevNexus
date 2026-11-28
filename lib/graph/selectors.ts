import { activeStore, activePositions, getGraphEdges } from './state';
import type { GraphEdge, NodeStore } from './types';

/**
 * Dynamic exports — these return pipeline output when loaded via loadGraphData(),
 * otherwise fall back to the expanded synthetic demo graph. The explorer, chatEngine, and
 * console all import these, so they automatically see whichever data is active.
 */
export const nodeStore = new Proxy({} as NodeStore, {
  get(_t, prop: string) {
    return activeStore()[prop];
  },
  ownKeys() {
    return Object.keys(activeStore());
  },
  getOwnPropertyDescriptor(_t, prop: string) {
    const store = activeStore();
    if (prop in store) return { enumerable: true, configurable: true, value: store[prop] };
  },
});
/**
 * Convenience accessor — returns a real array so .map(), .filter(), spread, etc.
 * all work naturally. The explorer and chatEngine import this.
 */
export const initialGraphEdges = new Proxy([] as GraphEdge[], {
  get(_t, prop) {
    const edges = getGraphEdges();
    if (prop === 'length') return edges.length;
    const arrayMethods = ['map','filter','forEach','slice','reduce','find','some','every','includes','indexOf'];
    if (typeof prop === 'string' && arrayMethods.includes(prop) || prop === Symbol.iterator) {
      const method: unknown = Reflect.get(edges, prop);
      return typeof method === 'function' ? method.bind(edges) : undefined;
    }
    const idx = typeof prop === 'string' ? Number(prop) : NaN;
    if (!isNaN(idx) && idx >= 0 && idx < edges.length) return edges[idx];
    return undefined;
  },
});

/** Returns dynamic positions when loaded, otherwise the demo positions. */
export const renderNodePositions = new Proxy({} as Record<string, { x: number; y: number }>, {
  get(_t, prop: string) {
    return activePositions()[prop];
  },
  ownKeys() {
    return Object.keys(activePositions());
  },
  getOwnPropertyDescriptor(_t, prop: string) {
    const pos = activePositions();
    if (prop in pos) return { enumerable: true, configurable: true, value: pos[prop] };
  },
});
