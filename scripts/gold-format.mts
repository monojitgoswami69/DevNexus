import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function sortedGraph<N extends { id: string }, E extends { source: string; target: string; label: string; id: string }>(graph: { nodes: N[]; edges: E[] }) {
  return {
    nodes: [...graph.nodes].sort((a, b) => compare(a.id, b.id)),
    edges: [...graph.edges].sort((a, b) => compare(a.source, b.source) || compare(a.target, b.target) || compare(a.label, b.label) || compare(a.id, b.id)),
  };
}

// Keep ordered arrays (including call arguments and stages) in their original order.
export function writeSnapshot(dir: string, name: string, value: unknown) {
  const text = JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => compare(a, b)));
  }, 2);
  writeFileSync(join(dir, `${name}.json`), `${text}\n`, { flag: 'wx' });
}

// Public contracts retain every observed key and structural variant, never scalar values.
function shape(value: unknown): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return [...new Set(value.map(item => JSON.stringify(shape(item))))].sort(compare).map(text => JSON.parse(text));
  }
  if (typeof value !== 'object') return typeof value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => compare(a, b)).map(([k, v]) => [k, shape(v)]));
}

export async function captureResponse(response: Response, expectedStatus: number) {
  assert.equal(response.status, expectedStatus, `${response.url || 'route handler'} status`);
  const body = await response.json();
  return { body, contract: { status: response.status, body: shape(body) } };
}
