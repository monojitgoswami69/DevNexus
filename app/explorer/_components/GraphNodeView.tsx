import { memo } from 'react';
import type { GraphNode } from '@/lib/graphStore';
import { nodeLabelPositions } from '@/lib/graphStore';
import { renderNodeBackdropMask, renderNodeShape } from '@/app/explorer/_components/NodeGlyph';

/**
 * Memoized node renderer — same rationale as GraphEdgeView.
 */
export const GraphNodeView = memo(function GraphNodeView({
  node,
  pos,
  isSelected,
  dimmed,
  theme,
  onSelect,
}: {
  node: GraphNode;
  pos: { x: number; y: number };
  isSelected: boolean;
  dimmed: boolean;
  theme: string;
  onSelect: (node: GraphNode) => void;
}) {
  const nodeStyle = dimmed
    ? { opacity: 0.2, filter: 'blur(1.5px)' }
    : { opacity: 1.0, filter: 'none' };

  const labelPos = nodeLabelPositions[node.id] || 'bottom';
  let textAnchor: 'middle' | 'start' | 'end' = 'middle';
  let dx = 0;
  let dy = 0;

  switch (labelPos) {
    case 'top':
      textAnchor = 'middle';
      dx = 0;
      dy = -34;
      break;
    case 'bottom':
      textAnchor = 'middle';
      dx = 0;
      dy = 40;
      break;
    case 'left':
      textAnchor = 'end';
      dx = -32;
      dy = 4;
      break;
    case 'right':
      textAnchor = 'start';
      dx = 32;
      dy = 4;
      break;
  }

  return (
    <g
      id={`node-${node.id}`}
      transform={`translate(${pos.x}, ${pos.y}) scale(${isSelected ? 1.25 : 1})`}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(node);
      }}
      className="transition-all duration-200 cursor-pointer group"
    >
      {/* 100% Opaque Backdrop Mask (Never Transparent — Blocks Lines Underneath) */}
      {renderNodeBackdropMask(node, theme)}

      {/* Node Shape + Text Label (Dimmed when unselected) */}
      <g style={nodeStyle} className="transition-all duration-200">
        {renderNodeShape(node, isSelected)}

        {/* Smart Text Label with Theme-Aware Contrast Halo (Borderless) */}
        <g transform={`translate(${dx}, ${dy})`} className="pointer-events-none select-none">
          <text
            textAnchor={textAnchor}
            y="0"
            className="font-extrabold text-[11px] fill-black dark:fill-[#ECEFF4] font-mono tracking-tight paint-order-stroke stroke-white dark:stroke-[#1E222A] stroke-[4px] stroke-linejoin-round"
          >
            {node.name}
          </text>
          <text
            textAnchor={textAnchor}
            y="0"
            className="font-extrabold text-[11px] fill-black dark:fill-[#ECEFF4] font-mono tracking-tight"
          >
            {node.name}
          </text>
        </g>
      </g>
    </g>
  );
});
