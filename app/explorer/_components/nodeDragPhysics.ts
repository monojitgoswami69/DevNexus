import { moveGraphNode, type GraphScene } from './graphDrawing';

interface Point { x: number; y: number }

export interface NodeDragMotion {
  scene: GraphScene;
  nodeId: string;
  origin: Point;
  target: Point;
  neighbors: Array<{ id: string; rest: Point; position: Point; velocity: Point }>;
  lastFrame: number | null;
  held: boolean;
}

export function beginNodeDrag(scene: GraphScene, nodeId: string, origin: Point): NodeDragMotion {
  const neighbors: NodeDragMotion['neighbors'] = [];
  const seen = new Set([nodeId]);
  const picked = scene.placed.get(nodeId)?.node;
  for (const links of [picked?.direct_dependencies, picked?.direct_dependents]) {
    if (!links) continue;
    for (const { id } of links.slice(0, 128)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const node = scene.placed.get(id);
      // Pull nearby neighbors only, so dragging a module never moves an entire repo.
      if (!node || Math.hypot(node.position.x - origin.x, node.position.y - origin.y) > 1100) continue;
      const rest = { ...node.position };
      neighbors.push({ id, rest, position: { ...rest }, velocity: { x: 0, y: 0 } });
      if (neighbors.length === 24) break;
    }
    if (neighbors.length === 24) break;
  }
  return { scene, nodeId, origin, target: origin, neighbors, lastFrame: null, held: true };
}

export function finishNodeDrag(motion: NodeDragMotion) {
  for (const neighbor of motion.neighbors) moveGraphNode(motion.scene, neighbor.id, neighbor.rest);
}

export function stepNodeDrag(motion: NodeDragMotion, timestamp: number): boolean {
  const dt = motion.lastFrame === null ? 1 / 60 : Math.min(0.032, (timestamp - motion.lastFrame) / 1000);
  motion.lastFrame = timestamp;
  const dx = motion.held ? motion.target.x - motion.origin.x : 0;
  const dy = motion.held ? motion.target.y - motion.origin.y : 0;
  const pull = Math.min(0.22, 230 / Math.max(1, Math.hypot(dx, dy)));
  let moving = false;
  for (const neighbor of motion.neighbors) {
    const targetX = neighbor.rest.x + dx * pull;
    const targetY = neighbor.rest.y + dy * pull;
    const { position, velocity } = neighbor;
    velocity.x += ((targetX - position.x) * 220 - velocity.x * 20) * dt;
    velocity.y += ((targetY - position.y) * 220 - velocity.y * 20) * dt;
    position.x += velocity.x * dt;
    position.y += velocity.y * dt;
    const done = Math.abs(targetX - position.x) + Math.abs(targetY - position.y) < 0.4 &&
      Math.abs(velocity.x) + Math.abs(velocity.y) < 2;
    moveGraphNode(motion.scene, neighbor.id, done ? { x: targetX, y: targetY } : { ...position });
    moving ||= !done;
  }
  return moving;
}
