import type { GraphEdge, GraphNode } from './types';

interface Point {
  x: number;
  y: number;
}

export interface GraphLayoutRegion extends Point {
  id: string;
  label: string;
  anchorId: string | null;
  nodeCount: number;
  width: number;
  height: number;
}

interface LayoutGroup {
  id: string;
  neighbors?: Map<LayoutGroup, number>;
}

interface FileGroup extends LayoutGroup {
  nodes: GraphNode[];
}

interface DirectoryGroup extends LayoutGroup {
  files: Map<string, FileGroup>;
}

interface Area extends LayoutGroup {
  label: string;
  anchorId: string | null;
  directories: Map<string, DirectoryGroup>;
  nodeCount: number;
}

interface Circle extends Point {
  radius: number;
}

interface Block {
  group: LayoutGroup;
  radius: number;
}

type Placed<T> = Circle & { block: T };
type NodeBlock = Block & { nodes: (Point & { id: string })[] };
type DirectoryBlock = Block & { positioned: Placed<NodeBlock>[] };

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const NODE_RADIUS = 26;
const NODE_SPACING = 86;
const FILE_GAP = 34;
const DIRECTORY_GAP = 56;
const AREA_GAP = 140;
const AREA_PADDING = 46;

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function seedFraction(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  }
  return (hash >>> 0) / 2 ** 32;
}

function circleIndex(cellSize: number) {
  const cells = new Map<string, Set<Circle>>();
  const circles = new Set<Circle>();

  function visit(circle: Circle, visitCell: (key: string) => boolean | void) {
    const left = Math.floor((circle.x - circle.radius) / cellSize);
    const right = Math.floor((circle.x + circle.radius) / cellSize);
    const top = Math.floor((circle.y - circle.radius) / cellSize);
    const bottom = Math.floor((circle.y + circle.radius) / cellSize);
    for (let x = left; x <= right; x++) {
      for (let y = top; y <= bottom; y++) {
        if (visitCell(x + ':' + y)) return true;
      }
    }
    return false;
  }

  return {
    add(circle: Circle) {
      circles.add(circle);
      visit(circle, key => {
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, bucket = new Set());
        bucket.add(circle);
      });
    },
    remove(circle: Circle) {
      circles.delete(circle);
      visit(circle, key => {
        const bucket = cells.get(key)!;
        bucket.delete(circle);
        if (!bucket.size) cells.delete(key);
      });
    },
    overlaps(circle: Circle) {
      const hits = (other: Circle) => (circle.x - other.x) ** 2 + (circle.y - other.y) ** 2
        < (circle.radius + other.radius) ** 2;
      if (circles.size < 12) {
        for (const other of circles) if (hits(other)) return true;
        return false;
      }
      return visit(circle, key => {
        const bucket = cells.get(key);
        if (bucket) for (const other of bucket) if (hits(other)) return true;
        return false;
      });
    },
  };
}

// Bring linked groups closer with a fixed number of passes, preserving clearance.
function moveLinkedGroups<T extends Block>(circles: Placed<T>[], index: ReturnType<typeof circleIndex>) {
  const byGroup = new Map(circles.map(circle => [circle.block.group, circle]));
  const linked = circles.flatMap(circle => {
    const neighbors = circle.block.group.neighbors;
    if (!neighbors?.size) return [];
    const targets = [...neighbors]
      .sort(([a, aWeight], [b, bWeight]) => bWeight - aWeight || compare(a.id, b.id))
      .slice(0, 8)
      .map(([group, weight]) => ({ circle: byGroup.get(group)!, weight: Math.sqrt(weight) }));
    return [{ circle, targets }];
  });
  const passes = linked.length > 4_000 ? 2 : 5;
  for (let pass = 0; pass < passes; pass++) {
    for (const { circle, targets } of linked) {
      let x = 0;
      let y = 0;
      let weight = 0;
      for (const target of targets) {
        x += target.circle.x * target.weight;
        y += target.circle.y * target.weight;
        weight += target.weight;
      }
      const dx = x / weight - circle.x;
      const dy = y / weight - circle.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1) continue;
      const fraction = Math.min(0.22, Math.max(24, circle.radius / 4) / distance);
      index.remove(circle);
      for (const step of [fraction, fraction / 2, fraction / 4]) {
        const candidate = { x: circle.x + dx * step, y: circle.y + dy * step, radius: circle.radius };
        if (!index.overlaps(candidate)) {
          circle.x = candidate.x;
          circle.y = candidate.y;
          break;
        }
      }
      index.add(circle);
    }
  }
}

// A golden-angle search spreads each size band around the center. Restarting the
// search for smaller blocks lets them fill open space between larger groups.
function pack<T extends Block>(blocks: T[], gap: number, seed: string): { radius: number; positioned: Placed<T>[] } {
  const positioned: Placed<T>[] = [];
  blocks.sort((a, b) => b.radius - a.radius || compare(a.group.id, b.group.id));
  const [first, ...remaining] = blocks;
  if (!first) return { radius: 0, positioned };
  if (!remaining.length) {
    return { radius: first.radius, positioned: [{ x: 0, y: 0, radius: first.radius, block: first }] };
  }

  const occupiedRadius = (block: T) => block.radius + gap / 2;
  let squaredRadii = 0;
  for (const block of blocks) squaredRadii += occupiedRadius(block) ** 2;
  const index = circleIndex(2 * Math.sqrt(squaredRadii / blocks.length));
  const center = { block: first, radius: occupiedRadius(first), x: 0, y: 0 };
  positioned.push(center);
  index.add(center);

  const rotation = seedFraction(seed) * 2 * Math.PI;
  let band = Infinity;
  let probe = 1;
  for (const block of remaining) {
    const radius = occupiedRadius(block);
    const nextBand = Math.floor(Math.log2(radius));
    if (nextBand !== band) {
      band = nextBand;
      probe = 1;
    }
    const spacing = 2 ** band * 1.55;
    probe = Math.max(probe, Math.ceil(((center.radius + radius) / spacing) ** 2));
    const circle = { block, radius, x: 0, y: 0 };
    do {
      const angle = probe * GOLDEN_ANGLE + rotation;
      const distance = spacing * Math.sqrt(probe++);
      circle.x = distance * Math.cos(angle);
      circle.y = distance * Math.sin(angle);
    } while (index.overlaps(circle));
    index.add(circle);
    positioned.push(circle);
  }
  if (positioned.some(circle => circle.block.group.neighbors?.size)) moveLinkedGroups(positioned, index);

  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const { x, y, block } of positioned) {
    left = Math.min(left, x - block.radius);
    right = Math.max(right, x + block.radius);
    top = Math.min(top, y - block.radius);
    bottom = Math.max(bottom, y + block.radius);
  }
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  let radius = 0;
  for (const circle of positioned) {
    circle.x -= centerX;
    circle.y -= centerY;
    radius = Math.max(radius, Math.hypot(circle.x, circle.y) + circle.block.radius);
  }
  return { radius, positioned };
}

function makeFileBlock(group: FileGroup): NodeBlock {
  const ordered = group.nodes.sort((a, b) =>
    Number(b.type === 'Module') - Number(a.type === 'Module') ||
    (a.line_range?.start ?? 0) - (b.line_range?.start ?? 0) || compare(a.id, b.id));
  const rotation = seedFraction(group.id) * 2 * Math.PI;
  let radius = NODE_RADIUS;
  const nodes = ordered.map((node, index) => {
    if (!index) return { id: node.id, x: 0, y: 0 };
    const angle = index * GOLDEN_ANGLE + rotation;
    const distance = NODE_SPACING * Math.sqrt(index) + 14 * (seedFraction(node.id) - 0.5);
    radius = Math.max(radius, distance + NODE_RADIUS);
    return { id: node.id, x: distance * Math.cos(angle), y: distance * Math.sin(angle) };
  });
  return { group, nodes, radius };
}

function directoryFor(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

function increaseWeight(group: LayoutGroup, neighbor: LayoutGroup) {
  const neighbors = group.neighbors ??= new Map();
  neighbors.set(neighbor, (neighbors.get(neighbor) ?? 0) + 1);
}

function makeAreas(nodes: GraphNode[], edges: GraphEdge[]): Area[] {
  const paths = new Map<string, string>();
  const subsystems = new Map<string, GraphNode & { type: 'Subsystem' }>();
  for (const node of nodes) {
    if (node.file_path) paths.set(node.id, node.file_path.replaceAll('\\', '/'));
    if (node.type === 'Subsystem') subsystems.set(node.id, node);
  }

  const containedPaths = new Map<string, string>();
  const subsystemByNode = new Map<string, string>();
  for (const edge of edges) {
    if (edge.label === 'PART_OF' && subsystems.has(edge.target)) {
      const previous = subsystemByNode.get(edge.source);
      if (!previous || compare(edge.target, previous) < 0) subsystemByNode.set(edge.source, edge.target);
    }
    if (edge.label === 'CONTAINS' && !paths.has(edge.target)) {
      const parentPath = paths.get(edge.source);
      const previous = containedPaths.get(edge.target);
      if (parentPath && (!previous || compare(parentPath, previous) < 0)) containedPaths.set(edge.target, parentPath);
    }
  }

  // Pick one area per file so symbols and their module stay together even when
  // they participate in different communities or only some have PART_OF edges.
  const subsystemVotes = new Map<string, Map<string, number>>();
  for (const [nodeId, subsystemId] of subsystemByNode) {
    const path = paths.get(nodeId) ?? containedPaths.get(nodeId);
    if (!path) continue;
    const votes = subsystemVotes.get(path) ?? new Map<string, number>();
    votes.set(subsystemId, (votes.get(subsystemId) ?? 0) + 1);
    subsystemVotes.set(path, votes);
  }
  const subsystemByFile = new Map<string, string>();
  for (const [path, votes] of subsystemVotes) {
    let bestId = '';
    let bestCount = 0;
    for (const [id, count] of votes) {
      if (count > bestCount || (count === bestCount && compare(id, bestId) < 0)) {
        bestId = id;
        bestCount = count;
      }
    }
    subsystemByFile.set(path, bestId);
  }

  const areas = new Map<string, Area>();
  const membership = new Map<string, { area: Area; directory?: DirectoryGroup; file?: FileGroup }>();
  for (const node of nodes) {
    const path = paths.get(node.id) ?? containedPaths.get(node.id) ?? '';
    const directoryPath = directoryFor(path);
    const directoryArea = directoryPath.split('/', 2).join('/');
    const subsystemId = node.type === 'Subsystem' ? node.id : path ? subsystemByFile.get(path) : subsystemByNode.get(node.id);
    const subsystem = subsystemId === undefined ? undefined : subsystems.get(subsystemId);
    const id = subsystem ? 'subsystem/' + subsystem.id : path ? 'directory/' + directoryArea : 'repository';
    let area = areas.get(id);
    if (!area) {
      area = {
        id,
        label: subsystem ? subsystem.label || subsystem.name : path ? directoryArea || 'Project root' : 'Repository',
        anchorId: subsystem?.id ?? null,
        nodeCount: 0,
        directories: new Map(),
      };
      areas.set(id, area);
    }
    area.nodeCount++;
    if (node.type === 'Subsystem') {
      membership.set(node.id, { area });
      continue;
    }

    let directory = area.directories.get(directoryPath);
    if (!directory) area.directories.set(directoryPath, directory = { id: directoryPath, files: new Map() });
    const fileKey = path ? 'file/' + path : 'type/' + node.type;
    let file = directory.files.get(fileKey);
    if (!file) directory.files.set(fileKey, file = { id: fileKey, nodes: [] });
    file.nodes.push(node);
    membership.set(node.id, { area, directory, file });
  }
  for (const edge of edges) {
    if (edge.label === 'PART_OF') continue;
    const from = membership.get(edge.source);
    const to = membership.get(edge.target);
    if (!from || !to) continue;

    // Add attraction at the first level where the two symbols diverge.
    const level = from.area !== to.area ? 'area' : from.directory !== to.directory ? 'directory' : 'file';
    const source = from[level];
    const target = to[level];
    if (source && target && source !== target) {
      increaseWeight(source, target);
      increaseWeight(target, source);
    }
  }
  return [...areas.values()];
}

export function computeAtlasLayout(nodes: GraphNode[], edges: GraphEdge[]): {
  positions: Record<string, Point>;
  regions: GraphLayoutRegion[];
} {
  const positions: Record<string, Point> = Object.create(null);
  const regions: GraphLayoutRegion[] = [];
  const areas = makeAreas(nodes, edges).map(group => {
    const directories = [...group.directories.values()].map<DirectoryBlock>(directory => {
      const files = [...directory.files.values()].map(makeFileBlock);
      return { group: directory, ...pack(files, FILE_GAP, directory.id) };
    });
    if (group.anchorId) {
      const anchor = { group: { id: group.anchorId }, radius: NODE_RADIUS, nodes: [{ id: group.anchorId, x: 0, y: 0 }] };
      directories.push({ group: anchor.group, ...pack([anchor], FILE_GAP, group.id) });
    }
    const content = pack(directories, DIRECTORY_GAP, group.id);
    return { group, positioned: content.positioned, radius: content.radius + AREA_PADDING };
  });

  const averageRadius = areas.reduce((sum, area) => sum + area.radius, 0) / Math.max(1, areas.length);
  const areaGap = AREA_GAP + Math.min(360, averageRadius * 0.35);
  for (const { x, y, block } of pack(areas, areaGap, 'repository').positioned) {
    const { group, radius } = block;
    regions.push({
      id: group.id, label: group.label, anchorId: group.anchorId, nodeCount: group.nodeCount,
      x: x - radius, y: y - radius, width: radius * 2, height: radius * 2,
    });
    for (const directory of block.positioned) {
      for (const file of directory.block.positioned) {
        for (const node of file.block.nodes) {
          positions[node.id] = { x: x + directory.x + file.x + node.x, y: y + directory.y + file.y + node.y };
        }
      }
    }
  }
  return { positions, regions };
}

export function computeLayout(nodes: GraphNode[], edges: GraphEdge[]): Record<string, Point> {
  return computeAtlasLayout(nodes, edges).positions;
}
