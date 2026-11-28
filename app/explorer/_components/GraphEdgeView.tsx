import { memo } from 'react';

/**
 * Memoized edge renderer. Pan/zoom mutates only the parent transform; stable
 * props mean thousands of path elements no longer re-render on every wheel
 * tick (previously the whole SVG tree re-rendered per frame).
 */
export const GraphEdgeView = memo(function GraphEdgeView({
  edge,
  sourcePos,
  targetPos,
  dimmed,
}: {
  edge: { id: string; label: string };
  sourcePos: { x: number; y: number };
  targetPos: { x: number; y: number };
  dimmed: boolean;
}) {
  const edgeStyle = dimmed
    ? { opacity: 0.18, filter: 'blur(1px)' }
    : { opacity: 1, filter: 'none' };

  let strokeColor = '#000000';
  let strokeDash = 'none';

  if (edge.label === 'HANDLES') {
    strokeColor = '#EBCB8B'; // Gold API linkage
  } else if (edge.label === 'IMPORTS') {
    strokeColor = '#81A1C1'; // Frost blue module linkage
    strokeDash = '4 4';
  } else if (edge.label === 'RENDERS') {
    strokeColor = '#D08770'; // Orange component composition
  } else if (edge.label === 'EXTENDS') {
    strokeColor = '#8FBCBB'; // Frost teal inheritance
    strokeDash = '6 3';
  } else if (edge.label === 'GOVERNS') {
    strokeColor = '#BF616A'; // Red decision governance
    strokeDash = '2 4';
  } else if (edge.label === 'AUTHORED') {
    strokeColor = '#D087A0'; // Rose ownership
    strokeDash = '1 5';
  } else if (edge.label === 'PART_OF') {
    strokeColor = '#4C566A'; // Slate community membership
    strokeDash = '1 4';
  } else if (edge.label === 'RUNS') {
    strokeColor = '#EBCB8B'; // Gold job execution
    strokeDash = '7 4';
  } else if (edge.label === 'DEPLOYS') {
    strokeColor = '#8FBCBB'; // Frost teal deployment
  } else if (edge.label === 'DEPENDS_ON') {
    strokeColor = '#5E81AC'; // Blue internal dependency
    strokeDash = '5 4';
  } else if (edge.label === 'DOCUMENTS') {
    strokeColor = '#88C0D0'; // Cyan documentation
    strokeDash = '2 3';
  } else if (edge.label === 'READS_FROM' || edge.label === 'WRITES_TO') {
    strokeColor = '#A3BE8C'; // Sage green DB linkage
  } else if (edge.label === 'USES') {
    strokeColor = '#5E81AC'; // Muted teal
    strokeDash = '5 5'; // Dashed line for External Dependency
  } else if (edge.label === 'HAS_METHOD') {
    strokeColor = '#D087A0'; // Muted dusty-rose
    strokeDash = '2 4'; // Dotted line for Class Membership
  } else if (edge.label === 'CONTAINS') {
    strokeColor = '#4C566A'; // Muted gray for containment
    strokeDash = '1 3'; // Fine dotted for structural hierarchy
  } else {
    strokeColor = '#88C0D0'; // CALLS (Cyan)
  }

  // Smooth Orthogonal / Curved Path for Clean Architectural Flow
  const dy = targetPos.y - sourcePos.y;
  const isHorizontal = Math.abs(dy) < 30;

  const pathD = isHorizontal
    ? `M ${sourcePos.x} ${sourcePos.y} L ${targetPos.x} ${targetPos.y}`
    : `M ${sourcePos.x} ${sourcePos.y} C ${sourcePos.x} ${sourcePos.y + dy * 0.45}, ${targetPos.x} ${targetPos.y - dy * 0.45}, ${targetPos.x} ${targetPos.y}`;

  return (
    <g style={edgeStyle} className="transition-all duration-200">
      <path d={pathD} fill="none" stroke="#000000" strokeWidth="5" strokeDasharray={strokeDash} strokeLinecap="round" />
      <path d={pathD} fill="none" stroke={strokeColor} strokeWidth="3" strokeDasharray={strokeDash} strokeLinecap="round" />
    </g>
  );
});
