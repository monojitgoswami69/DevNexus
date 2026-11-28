import { memo, useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { activePositions, activeRegions, activeStore, getGraphEdges } from '@/lib/graph/state';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';
import { drawGraph, makeGraphScene, moveGraphNode, type DrawnNode } from './graphDrawing';
import { beginNodeDrag, finishNodeDrag, stepNodeDrag, type NodeDragMotion } from './nodeDragPhysics';

interface GraphPointer {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  node: DrawnNode | undefined;
  moved: boolean;
}

function hitNode(points: DrawnNode[], x: number, y: number) {
  let closest: DrawnNode | undefined;
  let best = Infinity;
  for (const point of points) {
    const distance = Math.hypot(x - point.x, y - point.y);
    if (distance <= Math.max(7, point.radius + 3) && distance < best) {
      closest = point;
      best = distance;
    }
  }
  return closest;
}

type Props = Pick<ExplorerModel, 'theme' | 'hideGraph' | 'selectedNodeId' | 'setSelectedNodeId' | 'activeBlastRadius' | 'setActiveBlastRadius' |
  'zoomScale' | 'panPosition' | 'centerOnRegion' | 'panGraphBy' | 'movedNodePositions' | 'availableCanvasWidth' | 'graphVersion'>;

export const GraphCanvas = memo(function GraphCanvas({
  theme, hideGraph, selectedNodeId, setSelectedNodeId, activeBlastRadius, setActiveBlastRadius, zoomScale, panPosition, centerOnRegion, panGraphBy, movedNodePositions,
  availableCanvasWidth, graphVersion,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const points = useRef<DrawnNode[]>([]);
  const redraw = useRef<(() => void) | null>(null);
  const pointer = useRef<GraphPointer | null>(null);
  const motion = useRef<NodeDragMotion | null>(null);
  const scene = useMemo(() => {
    if (hideGraph) return null;
    const current = makeGraphScene(activeStore(), activePositions(), getGraphEdges());
    for (const [id, position] of movedNodePositions) moveGraphNode(current, id, position);
    return current;
  }, [graphVersion, hideGraph, movedNodePositions]);
  const regions = useMemo(() => hideGraph ? [] : activeRegions(), [graphVersion, hideGraph]);
  const view = useRef({ scene, regions, panPosition, zoomScale, selectedNodeId, theme, activeBlastRadius });

  useEffect(() => {
    if (view.current.scene !== scene) {
      pointer.current = null;
      motion.current = null;
      points.current = [];
      const canvas = canvasRef.current;
      if (canvas) delete canvas.dataset.nodeDragging;
    }
    view.current = { scene, regions, panPosition, zoomScale, selectedNodeId, theme, activeBlastRadius };
    redraw.current?.();
  }, [scene, regions, panPosition, zoomScale, selectedNodeId, theme, activeBlastRadius]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    let frame: number | undefined;
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;
    const schedule = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(timestamp => {
        frame = undefined;
        if (!width || !height) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6_000_000 / (width * height)));
        const pixelWidth = Math.max(1, Math.floor(width * ratio));
        const pixelHeight = Math.max(1, Math.floor(height * ratio));
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
        const current = view.current;
        if (!current.scene) {
          points.current = [];
          context.clearRect(0, 0, width, height);
          return;
        }
        const activeMotion = motion.current;
        if (activeMotion) {
          if (stepNodeDrag(activeMotion, timestamp)) schedule();
          else if (!activeMotion.held) motion.current = null;
        }
        points.current = drawGraph(context, current.scene, current.regions, {
          width, height, zoom: current.zoomScale, pan: current.panPosition,
          selectedId: current.selectedNodeId, activeId: activeMotion?.held ? activeMotion.nodeId : null, dark: current.theme === 'dark',
          blastRadius: current.activeBlastRadius,
        });
      });
    };
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      ({ width, height } = entry.contentRect);
      schedule();
    });
    observer.observe(canvas);
    redraw.current = schedule;
    schedule();
    return () => {
      redraw.current = null;
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, []);

  const pointOnCanvas = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || pointer.current || !scene) return;
    const { x, y } = pointOnCanvas(e);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic or inactive pointer */ }
    pointer.current = { id: e.pointerId, startX: x, startY: y, lastX: x, lastY: y,
      node: hitNode(points.current, x, y), moved: false };
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = pointer.current;
    if (!drag || drag.id !== e.pointerId || !scene) return;
    const { x, y } = pointOnCanvas(e);
    const dx = x - drag.startX;
    const dy = y - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      if (drag.node) {
        if (motion.current) finishNodeDrag(motion.current);
        const item = scene.placed.get(drag.node.node.id);
        if (!item) return;
        motion.current = beginNodeDrag(scene, item.node.id, item.position);
        e.currentTarget.dataset.nodeDragging = 'true';
        setSelectedNodeId(null);
      }
    }
    if (drag.node && motion.current?.held) {
      const current = motion.current;
      const target = { x: current.origin.x + dx / zoomScale, y: current.origin.y + dy / zoomScale };
      current.target = target;
      moveGraphNode(scene, current.nodeId, target);
      movedNodePositions.set(current.nodeId, target);
      redraw.current?.();
    } else {
      panGraphBy(x - drag.lastX, y - drag.lastY);
    }
    drag.lastX = x;
    drag.lastY = y;
  };

  const endPointer = (e: PointerEvent<HTMLCanvasElement>, cancelled = false) => {
    const drag = pointer.current;
    if (!drag || drag.id !== e.pointerId) return;
    pointer.current = null;
    delete e.currentTarget.dataset.nodeDragging;
    if (motion.current?.held) {
      motion.current.held = false;
      motion.current.lastFrame = null;
      redraw.current?.();
    }
    if (!cancelled && !drag.moved) {
      setSelectedNodeId(drag.node?.node.id ?? null);
      if (!drag.node) setActiveBlastRadius(null);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      id="graph-canvas"
      aria-label="Repository graph. Drag a node to move it, or drag the background to pan. Use graph search or repository outline to find a node by name."
      className="relative z-10 block h-full touch-none cursor-grab bg-[#f2f5f9] active:cursor-grabbing dark:bg-[#232a37]"
      style={{ width: availableCanvasWidth === null ? '100%' : `${Math.max(1, availableCanvasWidth)}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={e => endPointer(e)}
      onPointerCancel={e => endPointer(e, true)}
      onLostPointerCapture={e => endPointer(e, true)}
      onDoubleClick={e => {
        if (!scene || zoomScale >= 0.45) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (hitNode(points.current, x, y)) return;
        const gx = (x - panPosition.x) / zoomScale;
        const gy = (y - panPosition.y) / zoomScale;
        const region = regions.find(r => {
          const xFromCenter = (gx - r.x - r.width / 2) / (r.width / 2);
          const yFromCenter = (gy - r.y - r.height / 2) / (r.height / 2);
          return xFromCenter ** 2 + yFromCenter ** 2 <= 1;
        });
        if (region) centerOnRegion({ minX: region.x, minY: region.y, maxX: region.x + region.width, maxY: region.y + region.height });
      }}
    />
  );
});
