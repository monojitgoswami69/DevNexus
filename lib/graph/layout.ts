import type { GraphEdge, GraphNode } from './types';

/**
 * Ordered architectural bands, top (orchestrators) to bottom (leaf resources).
 * Types sharing a band are placed side by side on the same row.
 */
const LAYER_ORDER = [
  { types: ['Service'], y: 60 },
  { types: ['Module'], y: 180 },
  { types: ['APIEndpoint', 'Job'], y: 300 },
  { types: ['Component'], y: 420 },
  { types: ['Class'], y: 540 },
  { types: ['Function'], y: 660 },
  { types: ['Type'], y: 780 },
  { types: ['DBTable', 'ExternalPackage', 'Package', 'Infra'], y: 900 },
  { types: ['Document', 'Decision', 'Asset'], y: 1020 },
  { types: ['Author', 'Subsystem'], y: 1140 },
];
const X_STEP = 220;

/**
 * Layered monotonic grid layout: each node type gets an architectural band,
 * functions are split into primary/secondary rows by fan-out, and any type
 * missing from the band map falls into the bottom row.
 */
export function computeLayout(nodes: GraphNode[], edges: GraphEdge[]): Record<string, { x: number; y: number }> {
  if (nodes.length > 2000) {
    const columns = Math.ceil(Math.sqrt(nodes.length * 1.5));
    const ordered = [...nodes].sort((a, b) => (a.file_path ?? '').localeCompare(b.file_path ?? '') ||
      (a.line_range?.start ?? 0) - (b.line_range?.start ?? 0) || a.id.localeCompare(b.id));
    return Object.fromEntries(ordered.map((node, i) => [node.id, { x: (i % columns) * X_STEP, y: Math.floor(i / columns) * 150 }]));
  }
  const positions: Record<string, { x: number; y: number }> = {};

  // Group by type
  const byType: Record<string, GraphNode[]> = {};
  for (const n of nodes) {
    const t = n.type;
    if (!byType[t]) byType[t] = [];
    byType[t].push(n);
  }

  // Edge count per node (for ordering within layer)
  const edgeCount = new Map<string, number>();
  for (const e of edges) {
    edgeCount.set(e.source, (edgeCount.get(e.source) ?? 0) + 1);
    edgeCount.set(e.target, (edgeCount.get(e.target) ?? 0) + 1);
  }

  // Place each group
  const place = (group: GraphNode[], yBase: number) => {
    const total = group.length;
    const start = Math.floor(total / 2);
    group.forEach((n, i) => {
      positions[n.id] = { x: (start + i) * X_STEP, y: yBase };
    });
  };

  const placed = new Set<string>();
  for (const band of LAYER_ORDER) {
    if (band.types[0] === 'Function') {
      // Functions: split into primary (handlers, high fan-out) vs secondary
      const fns = byType.Function ?? [];
      const sortedFns = [...fns].sort((a, b) => (edgeCount.get(b.id) ?? 0) - (edgeCount.get(a.id) ?? 0));
      const primaryFns = sortedFns.slice(0, Math.ceil(sortedFns.length / 2));
      const secondaryFns = sortedFns.slice(Math.ceil(sortedFns.length / 2));
      place(primaryFns, band.y);
      place(secondaryFns, band.y + 120);
      for (const n of fns) placed.add(n.type);
      continue;
    }
    const group: GraphNode[] = [];
    for (const type of band.types) {
      group.push(...(byType[type] ?? []));
      if (byType[type]) placed.add(type);
    }
    place(group, band.y);
  }

  // Catch-all for any type not in the band map.
  const rest = nodes.filter((n) => !placed.has(n.type));
  if (rest.length) place(rest, LAYER_ORDER.at(-1)!.y /* nonempty static bands above */ + 120);

  return positions;
}
