import { getTypeStyle } from '@/lib/graph/appearance';
import type { BlastRadiusData } from '@/lib/chatContract';
import type { GraphLayoutRegion } from '@/lib/graph/layout';
import type { GraphEdge, GraphNode } from '@/lib/graph/types';

type Point = { x: number; y: number };
type Bounds = { left: number; top: number; right: number; bottom: number };
type PlacedNode = {
  node: GraphNode; position: Point; color: string; landmark: boolean;
  index: number; degree: number; edges: { edge: PlacedEdge; color: string }[];
};
type PlacedEdge = { from: PlacedNode; to: PlacedNode; lane: number; parallelCount?: number };
type EdgeBatch = { color: string; structural: boolean; edges: PlacedEdge[] };
export type DrawnNode = Pick<PlacedNode, 'node' | 'position' | 'color' | 'landmark' | 'index'> & Point & { radius: number };
export type GraphScene = {
  tiles: Map<string, Set<PlacedNode>>;
  placed: Map<string, PlacedNode>;
  edgeBatches: EdgeBatch[];
  edgeCount: number;
};

const TILE = 640;
export const EDGE_COLORS: Record<GraphEdge['label'], string> = {
  CALLS: '#56a5bd', HANDLES: '#c39347', READS_FROM: '#76a264', WRITES_TO: '#a4a956',
  USES: '#8f95ab', HAS_METHOD: '#bd779d', CONTAINS: '#849bb4', IMPORTS: '#788dc6',
  RENDERS: '#cb826e', EXTENDS: '#6facb2', GOVERNS: '#aa87ac', AUTHORED: '#a096a2',
  PART_OF: '#78899e', RUNS: '#ad955d', DEPLOYS: '#ad806d', DEPENDS_ON: '#9a87c0',
  DOCUMENTS: '#8a9b9e',
};
const STRUCTURAL = new Set<GraphEdge['label']>(['CONTAINS', 'PART_OF', 'AUTHORED', 'DOCUMENTS', 'GOVERNS', 'USES']);
const REGION_TINTS = ['103,144,201', '166,124,190', '93,163,162', '181,143,86', '132,154,201', '142,166,113'];

const tileKey = (x: number, y: number) => `${Math.floor(x / TILE)}:${Math.floor(y / TILE)}`;

function addToTile(tiles: GraphScene['tiles'], key: string, item: PlacedNode) {
  const tile = tiles.get(key);
  if (tile) tile.add(item);
  else tiles.set(key, new Set([item]));
}

export function makeGraphScene(nodes: Record<string, GraphNode>, positions: Record<string, Point>, edges: readonly GraphEdge[]): GraphScene {
  const tiles: GraphScene['tiles'] = new Map();
  const placed: GraphScene['placed'] = new Map();
  for (const [id, node] of Object.entries(nodes)) {
    const position = positions[id];
    if (!position) continue;
    const landmark = node.type === 'Subsystem' || node.type === 'Service' || node.type === 'APIEndpoint';
    const item: PlacedNode = { node, position, color: getTypeStyle(node.type)?.color ?? '#8092a9', landmark, index: placed.size, degree: 0, edges: [] };
    placed.set(id, item);
    addToTile(tiles, tileKey(position.x, position.y), item);
  }

  const pairs = new Map<number, PlacedEdge>();
  const batches = new Map<GraphEdge['label'], EdgeBatch>();
  let edgeCount = 0;
  for (const { source, target, label } of edges) {
    const from = placed.get(source);
    const to = placed.get(target);
    if (!from || !to) continue;
    let batch = batches.get(label);
    if (!batch) {
      batch = { color: EDGE_COLORS[label] ?? '#7a91a9', structural: STRUCTURAL.has(label), edges: [] };
      batches.set(label, batch);
    }
    const item: PlacedEdge = { from, to, lane: 0 };
    const pair = Math.min(from.index, to.index) * placed.size + Math.max(from.index, to.index);
    const first = pairs.get(pair);
    if (first) {
      first.lane = 1;
      first.parallelCount = (first.parallelCount ?? 1) + 1;
      item.lane = first.parallelCount;
    } else {
      pairs.set(pair, item);
    }
    batch.edges.push(item);
    from.edges.push({ edge: item, color: batch.color });
    from.degree++;
    if (from !== to) {
      to.edges.push({ edge: item, color: batch.color });
      to.degree++;
    }
    edgeCount++;
  }
  return { tiles, placed, edgeBatches: [...batches.values()], edgeCount };
}

export function moveGraphNode(scene: GraphScene, id: string, position: Point): boolean {
  const item = scene.placed.get(id);
  if (!item || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return false;
  const previous = tileKey(item.position.x, item.position.y);
  const next = tileKey(position.x, position.y);
  if (previous !== next) {
    const tile = scene.tiles.get(previous);
    tile?.delete(item);
    if (!tile?.size) scene.tiles.delete(previous);
    addToTile(scene.tiles, next, item);
  }
  item.position = position;
  return true;
}

function visibleTiles(tiles: GraphScene['tiles'], bounds: Bounds): Iterable<Set<PlacedNode>> {
  const x0 = Math.floor(bounds.left / TILE);
  const x1 = Math.floor(bounds.right / TILE);
  const y0 = Math.floor(bounds.top / TILE);
  const y1 = Math.floor(bounds.bottom / TILE);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) >= tiles.size * 2) return tiles.values();
  const visible: Set<PlacedNode>[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const tile = tiles.get(`${x}:${y}`);
    if (tile) visible.push(tile);
  }
  return visible;
}

function appendLine(ctx: CanvasRenderingContext2D, x: number, y: number, tx: number, ty: number, bounds: Bounds) {
  const { left, right, top, bottom } = bounds;
  if ((x < left && tx < left) || (x > right && tx > right) ||
      (y < top && ty < top) || (y > bottom && ty > bottom)) return false;
  if (x >= left && x <= right && tx >= left && tx <= right &&
      y >= top && y <= bottom && ty >= top && ty <= bottom) {
    ctx.moveTo(x, y);
    ctx.lineTo(tx, ty);
    return true;
  }

  // Keep a crossing segment even when both endpoints are outside the viewport.
  const dx = tx - x;
  const dy = ty - y;
  const xEnter = dx === 0 ? 0 : ((dx > 0 ? left : right) - x) / dx;
  const xLeave = dx === 0 ? 1 : ((dx > 0 ? right : left) - x) / dx;
  const yEnter = dy === 0 ? 0 : ((dy > 0 ? top : bottom) - y) / dy;
  const yLeave = dy === 0 ? 1 : ((dy > 0 ? bottom : top) - y) / dy;
  const enter = Math.max(0, xEnter, yEnter);
  const leave = Math.min(1, xLeave, yLeave);
  if (enter > leave) return false;
  ctx.moveTo(x + dx * enter, y + dy * enter);
  ctx.lineTo(x + dx * leave, y + dy * leave);
  return true;
}

function appendEdge(ctx: CanvasRenderingContext2D, edge: PlacedEdge, zoom: number, pan: Point, bounds: Bounds, straight: boolean) {
  const { from, to, lane } = edge;
  const x = from.position.x * zoom + pan.x;
  const y = from.position.y * zoom + pan.y;
  const tx = to.position.x * zoom + pan.x;
  const ty = to.position.y * zoom + pan.y;
  const dx = tx - x;
  const dy = ty - y;
  const extent = Math.max(Math.abs(dx), Math.abs(dy));
  if (!extent) {
    const radius = 22 + Math.min(15, zoom * 10) + lane * 4;
    if (x + radius < bounds.left || x - radius > bounds.right || y < bounds.top || y - radius > bounds.bottom) return false;
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + radius, y - radius, x - radius, y - radius, x, y);
    return true;
  }
  if (!lane && straight) return appendLine(ctx, x, y, tx, ty, bounds);

  const orientation = from.index < to.index ? 1 : -1;
  const offset = lane % 2 ? (lane + 1) / 2 : -lane / 2;
  const bend = lane ? Math.min(17, extent * 0.24) * offset * orientation : Math.min(72, extent * 0.16);
  const cx = (x + tx) / 2 - dy / extent * bend;
  const cy = (y + ty) / 2 + dx / extent * bend;
  // A quadratic curve stays inside the convex hull of its endpoints and control point.
  if (Math.max(x, tx, cx) < bounds.left || Math.min(x, tx, cx) > bounds.right ||
      Math.max(y, ty, cy) < bounds.top || Math.min(y, ty, cy) > bounds.bottom) return false;
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(cx, cy, tx, ty);
  return true;
}

function drawEdges(ctx: CanvasRenderingContext2D, scene: GraphScene, width: number, height: number,
  zoom: number, pan: Point, focus: PlacedNode | undefined) {
  const neighbors = new Set<string>();
  const bounds = { left: -3, top: -3, right: width + 3, bottom: height + 3 };
  const dense = scene.edgeCount > 7_000;
  for (const batch of scene.edgeBatches) {
    ctx.strokeStyle = batch.color;
    const detail = zoom / (zoom + 0.22);
    ctx.globalAlpha = focus
      ? (batch.structural ? 0.03 : 0.10)
      : (batch.structural ? 0.04 + 0.10 * detail : 0.10 + 0.24 * detail);
    ctx.lineWidth = dense || batch.structural ? 0.55 : 0.85;
    ctx.beginPath();
    let segments = 0;
    for (const edge of batch.edges) {
      if (focus && (edge.from === focus || edge.to === focus)) continue;
      if (appendEdge(ctx, edge, zoom, pan, bounds, dense)) {
        // Bound each native stroke path without reducing the number of edges.
        if (++segments === 4096) {
          ctx.stroke();
          ctx.beginPath();
          segments = 0;
        }
      }
    }
    if (segments) ctx.stroke();
  }

  if (focus) {
    const highlighted = new Map<string, PlacedEdge[]>();
    for (const { edge, color } of focus.edges) {
      neighbors.add((edge.from === focus ? edge.to : edge.from).node.id);
      let list = highlighted.get(color);
      if (!list) highlighted.set(color, list = []);
      list.push(edge);
    }
    ctx.globalAlpha = 0.94;
    ctx.lineWidth = 1.7;
    for (const [color, edges] of highlighted) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      let segments = 0;
      for (const edge of edges) {
        if (appendEdge(ctx, edge, zoom, pan, bounds, dense) && ++segments === 4096) {
          ctx.stroke();
          ctx.beginPath();
          segments = 0;
        }
      }
      if (segments) ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  return neighbors;
}

function drawRegions(ctx: CanvasRenderingContext2D, regions: readonly GraphLayoutRegion[], width: number, height: number,
  zoom: number, pan: Point, dark: boolean) {
  const headers: { label: string; x: number; y: number; width: number }[] = [];
  for (const [index, region] of regions.entries()) {
    const w = region.width * zoom;
    const h = region.height * zoom;
    const x = region.x * zoom + pan.x;
    const y = region.y * zoom + pan.y;
    const centerX = x + w / 2;
    const centerY = y + h / 2;
    const rx = w * 0.66;
    const ry = h * 0.68;
    if (w < 9 || h < 9 || centerX + rx < 0 || centerX - rx > width || centerY + ry < 0 || centerY - ry > height) continue;
    const tint = REGION_TINTS[index % REGION_TINTS.length];
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(rx, ry);
    const gradient = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1);
    gradient.addColorStop(0, `rgba(${tint},${dark ? 0.18 : 0.16})`);
    gradient.addColorStop(0.52, `rgba(${tint},${dark ? 0.10 : 0.08})`);
    gradient.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();

    const labelY = y + Math.min(26, h * 0.15);
    if (w >= 104 && h >= 48 && centerX >= -110 && centerX <= width + 110 && labelY >= -24 && labelY <= height + 24 &&
        (!region.anchorId || zoom < 0.56)) {
      const label = region.label.length > 34 ? `…${region.label.slice(-33)}` : region.label;
      headers.push({ label, x: centerX, y: labelY, width: Math.min(w - 24, 220) });
    }
  }
  return headers;
}

export function drawGraph(
  ctx: CanvasRenderingContext2D,
  scene: GraphScene,
  regions: readonly GraphLayoutRegion[],
  { width, height, zoom, pan, selectedId, activeId, dark, blastRadius }: {
    width: number; height: number; zoom: number; pan: Point; selectedId: string | null;
    activeId?: string | null; dark: boolean; blastRadius?: BlastRadiusData | null;
  },
): DrawnNode[] {
  ctx.clearRect(0, 0, width, height);
  const focus = scene.placed.get(activeId ?? selectedId ?? '');
  const blastHops = blastRadius?.hop_by_node_id;
  const blastTargetId = blastRadius?.target_id;
  const headers = drawRegions(ctx, regions, width, height, zoom, pan, dark);
  const neighbors = drawEdges(ctx, scene, width, height, zoom, pan, focus);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = dark ? '#b5c4d9' : '#4f637d';
  for (const { label, x, y, width: maxWidth } of headers) ctx.fillText(label, x, y, maxWidth);

  const pad = 25;
  const bounds = { left: (-pan.x - pad) / zoom, top: (-pan.y - pad) / zoom,
    right: (width - pan.x + pad) / zoom, bottom: (height - pan.y + pad) / zoom };
  const overview = scene.placed.size > 180 && zoom < 0.45;
  // Bin nodes and labels in world coordinates (independent of pan) so panning never flickers or swaps winners.
  const worldCellSize = Math.max(overview ? 7 : 12, Math.ceil(Math.sqrt(width * height / 3200))) / zoom;
  const cells = new Map<string, { item: PlacedNode; point: DrawnNode; priority: number }>();
  const raised: DrawnNode[] = [];
  for (const tile of visibleTiles(scene.tiles, bounds)) for (const item of tile) {
    const { node, position, color, landmark, degree, index } = item;
    const x = position.x * zoom + pan.x;
    const y = position.y * zoom + pan.y;
    if (x < -pad || x > width + pad || y < -pad || y > height + pad) continue;
    const blastHop = blastHops && Object.hasOwn(blastHops, node.id) ? blastHops[node.id] : undefined;
    const pinned = node.id === selectedId || node.id === activeId || node.id === blastTargetId || blastHop !== undefined;
    const key = `${Math.floor(position.x / worldCellSize)}:${Math.floor(position.y / worldCellSize)}`;
    const priority = degree + Number(landmark) * 12 + Number(neighbors.has(node.id)) * 24 + (blastHop !== undefined ? 40 : 0);
    const existing = cells.get(key);
    if (!pinned && existing && (existing.priority > priority || (existing.priority === priority && existing.item.index <= index))) continue;
    const weight = Math.min(3.2, Math.log2(degree + 1) * 0.38);
    const radius = pinned ? 10.5 : landmark ? Math.min(10, 3.6 + zoom * 3.2 + weight) :
      Math.min(7, 1.8 + zoom * 2.9 + weight * (overview ? 0.64 : 1));
    const point: DrawnNode = { node, position, color, landmark, index, x, y, radius };
    if (pinned) raised.push(point);
    else cells.set(key, { item, point, priority });
  }
  const baseShown = Array.from(cells.values(), ({ point }) => point).sort((a, b) => a.index - b.index);
  raised.sort((a, b) => Number(a.node.id === activeId) - Number(b.node.id === activeId) || a.index - b.index);
  const shown = [...baseShown, ...raised];

  const labelCellW = 126 / zoom;
  const labelCellH = 23 / zoom;
  const labelSlot = ({ position }: DrawnNode) => `${Math.floor(position.x / labelCellW)}:${Math.floor(position.y / labelCellH)}`;
  // Decide label winners by deterministic node priority in world space so labels never pop in/out while panning.
  const labelWinners = new Set<string>();
  const labelSlots = new Set(raised.map(labelSlot));
  const labelCandidates = [...baseShown].sort((a, b) => {
    const pa = (scene.placed.get(a.node.id)?.degree ?? 0) + Number(a.landmark) * 12 + Number(neighbors.has(a.node.id)) * 24;
    const pb = (scene.placed.get(b.node.id)?.degree ?? 0) + Number(b.landmark) * 12 + Number(neighbors.has(b.node.id)) * 24;
    return pb - pa || a.index - b.index;
  });
  for (const item of labelCandidates) {
    const { node, landmark } = item;
    const connected = neighbors.has(node.id);
    const showLabel = zoom >= 0.56 || (landmark && zoom >= 0.3 && node.type !== 'Subsystem');
    if ((!showLabel && !connected) || (focus && !connected)) continue;
    const slot = labelSlot(item);
    if (labelSlots.has(slot)) continue;
    labelSlots.add(slot);
    labelWinners.add(node.id);
  }

  for (const item of shown) {
    const { x, y, radius, node, color } = item;
    const blastHop = blastHops && Object.hasOwn(blastHops, node.id) ? blastHops[node.id] : undefined;
    const inBlast = node.id === blastTargetId || blastHop !== undefined;
    const pinned = node.id === selectedId || node.id === activeId;
    const connected = neighbors.has(node.id);
    ctx.globalAlpha = blastRadius
      ? (inBlast || connected ? 1 : 0.25)
      : (focus && !pinned && !connected ? 0.36 : 1);
    ctx.beginPath();
    if (node.type === 'APIEndpoint') {
      ctx.moveTo(x, y - radius);
      ctx.lineTo(x + radius, y);
      ctx.lineTo(x, y + radius);
      ctx.lineTo(x - radius, y);
      ctx.closePath();
    } else if (node.type === 'Module' || node.type === 'Class' || node.type === 'DBTable') {
      ctx.roundRect(x - radius, y - radius, radius * 2, radius * 2, Math.min(3, radius / 2));
    } else {
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fillStyle = node.type === 'Subsystem' && dark ? '#92a2bb' :
      node.type === 'Document' && !dark ? '#a9b6c8' : color;
    ctx.fill();
    if (inBlast) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius + 4, 0, Math.PI * 2);
      ctx.strokeStyle = node.id === blastTargetId ? '#BF616A' : blastHop === 1 ? '#D08770' : '#EBCB8B';
      ctx.lineWidth = node.id === blastTargetId ? 2.8 : 2.1;
      ctx.stroke();
      ctx.restore();
    }
    if (pinned) {
      ctx.strokeStyle = dark ? '#eceff4' : '#283a55';
      ctx.lineWidth = node.id === activeId ? 2.8 : 2;
      ctx.stroke();
    }
    if (!pinned && !inBlast && !labelWinners.has(node.id)) continue;
    const label = node.name.length > 34 ? `${node.name.slice(0, 31)}…` : node.name;
    const labelY = y + radius + 9;
    ctx.strokeStyle = dark ? '#2e3440' : '#eceff4';
    ctx.lineWidth = 3;
    ctx.strokeText(label, x, labelY, 150);
    ctx.fillStyle = dark ? '#eceff4' : '#22334b';
    ctx.fillText(label, x, labelY, 150);
  }
  ctx.globalAlpha = 1;
  return shown;
}
