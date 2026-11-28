import { useMemo } from 'react';
import { nodeStore, initialGraphEdges, renderNodePositions } from '@/lib/graphStore';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';
import { GraphEdgeView } from '@/app/explorer/_components/GraphEdgeView';
import { GraphNodeView } from '@/app/explorer/_components/GraphNodeView';
import { ORIGIN_POS } from '@/app/explorer/positions';

export function GraphCanvas({ theme, isMounted, hideGraph, selectedNodeId, setSelectedNodeId, zoomScale, panPosition, isDragging, isInitialMounting, isWheelScrolling, centerOnNode, availableCanvasWidth, graphVersion }: Pick<ExplorerModel, 'theme' | 'isMounted' | 'hideGraph' | 'selectedNodeId' | 'setSelectedNodeId' | 'zoomScale' | 'panPosition' | 'isDragging' | 'isInitialMounting' | 'isWheelScrolling' | 'centerOnNode' | 'availableCanvasWidth' | 'graphVersion'>) {
  const { nodes, edges, byNode } = useMemo(() => {
    const nodes = Object.values(nodeStore);
    const edges = [...initialGraphEdges];
    const byNode = new Map<string, typeof edges>();
    if (nodes.length > 2000) {
      for (const edge of edges) {
        for (const id of new Set([edge.source, edge.target])) {
          const list = byNode.get(id);
          if (list) list.push(edge);
          else byNode.set(id, [edge]);
        }
      }
    }
    return { nodes, edges, byNode };
  }, [graphVersion]);
  const largeGraph = nodes.length > 2000;
  const width = availableCanvasWidth ?? (isMounted ? window.innerWidth : 0);
  const height = isMounted ? window.innerHeight : 0;
  const visible = largeGraph ? nodes.filter(node => {
    const pos = renderNodePositions[node.id];
    if (!pos) return false;
    const x = panPosition.x + pos.x * zoomScale;
    const y = panPosition.y + pos.y * zoomScale;
    return x >= -160 && x <= width + 160 && y >= -160 && y <= height + 160;
  }) : nodes;
  const visibleIds = largeGraph ? new Set(visible.map(node => node.id)) : null;
  const visibleEdges = visibleIds ? [...new Set(
    visible.flatMap(node => (byNode.get(node.id) ?? []).filter(edge =>
      visibleIds.has(edge.source) && visibleIds.has(edge.target),
    )),
  )] : edges;
  return (<>
      {/* FULL-PAGE SVG CANVAS WITH UNIFIED GRAPH & SMOOTH CENTERING */}
      <svg
        id="svg-canvas"
        style={{ width: availableCanvasWidth !== null ? `${availableCanvasWidth}px` : '100%' }}
        className="h-full cursor-grab active:cursor-grabbing bg-grid-pattern transition-[width] duration-200 ease-out relative z-20"
        onClick={(e) => {
          if ((e.target as HTMLElement).id === 'svg-canvas') {
            setSelectedNodeId(null);
          }
        }}
      >
        {isMounted && (
          <g
            transform={`translate(${panPosition.x}, ${panPosition.y}) scale(${zoomScale})`}
            style={{ transition: (!isDragging && !isWheelScrolling && !isInitialMounting) ? 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)' : 'none' }}
          >

          {/* EDGES LAYER — DISTINCT EDGE STYLES (CALLS, HANDLES, READ/WRITE, USES, HAS_METHOD) */}
          {/* Memoized: pan/zoom mutates only the parent transform, so thousands of
              path elements no longer re-render on every wheel tick. */}
          {!hideGraph && visibleEdges.map(edge => (
            <GraphEdgeView
              key={edge.id}
              edge={edge}
              sourcePos={renderNodePositions[edge.source] || ORIGIN_POS}
              targetPos={renderNodePositions[edge.target] || ORIGIN_POS}
              dimmed={Boolean(selectedNodeId)}
            />
          ))}

          {/* ALL NODES LAYER (UNIFIED MAIN GRAPH WITH UNIFORM DIM + BLUR RULE) */}
          {!hideGraph && visible.map(node => (
            <GraphNodeView
              key={node.id}
              node={node}
              pos={renderNodePositions[node.id] || ORIGIN_POS}
              isSelected={selectedNodeId === node.id}
              dimmed={selectedNodeId !== null && selectedNodeId !== node.id}
              theme={theme}
              onSelect={centerOnNode}
            />
          ))}

          </g>
        )}
      </svg>
</>);
}
