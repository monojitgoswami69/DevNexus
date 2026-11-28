import React, { useState, useEffect, useCallback } from 'react';
import { renderNodePositions } from '@/lib/graphStore';
import type { ChangelogDiffData } from '@/lib/chatEngine';

interface Point { x: number; y: number }

export function useDiffViewport(movedNodePositions?: ReadonlyMap<string, Point>) {
  const [activeChangelogDiff, setActiveChangelogDiff] = useState<ChangelogDiffData | null>(null);
  const [diffPan, setDiffPan] = useState({ x: 220, y: 180 });
  const [diffZoom, setDiffZoom] = useState(0.85);
  const [isDiffDragging, setIsDiffDragging] = useState(false);
  const [diffDragStart, setDiffDragStart] = useState({ x: 0, y: 0 });

  const handleDiffMouseDown = (e: React.MouseEvent) => {
    setIsDiffDragging(true);
    setDiffDragStart({ x: e.clientX - diffPan.x, y: e.clientY - diffPan.y });
  };

  const handleDiffMouseMove = (e: React.MouseEvent) => {
    if (!isDiffDragging) return;
    setDiffPan({ x: e.clientX - diffDragStart.x, y: e.clientY - diffDragStart.y });
  };

  const handleDiffMouseUp = () => {
    setIsDiffDragging(false);
  };

  const handleDiffWheel = (e: React.WheelEvent) => {
    const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;
    setDiffZoom(prev => Math.min(Math.max(prev * zoomFactor, 0.05), 2.5));
  };

  const centerDiffView = useCallback((diff: ChangelogDiffData | null) => {
    if (!diff) return;
    const targetIds = new Set([
      ...diff.removed_node_ids,
      ...diff.added_or_modified_nodes.map(node => node.id),
      ...diff.impacted_node_ids,
      ...(diff.edge_changes?.flatMap(edge => [edge.source, edge.target]) ?? []),
      ...(diff.split_nodes?.map(split => split.source_id) ?? []),
      ...(diff.merged_nodes?.flatMap(merge => merge.source_ids) ?? []),
    ]);
    const targetPositions: Point[] = [];
    for (const id of targetIds) {
      const point = movedNodePositions?.get(id) ?? renderNodePositions[id];
      if (point) targetPositions.push(point);
      if (targetPositions.length === 160) break;
    }

    let centerX = 450;
    let centerY = 300;
    let zoom = 0.85;
    if (targetPositions.length > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of targetPositions) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      centerX = (minX + maxX) / 2;
      centerY = (minY + maxY) / 2;
      const spanX = Math.max(120, maxX - minX + 160);
      const spanY = Math.max(120, maxY - minY + 160);
      zoom = Math.min(1.1, Math.max(0.05, Math.min(680 / spanX, 460 / spanY)));
    }

    setDiffZoom(zoom);
    setDiffPan({ x: Math.round(380 - centerX * zoom), y: Math.round(260 - centerY * zoom) });
  }, [movedNodePositions]);

  useEffect(() => {
    if (activeChangelogDiff) {
      centerDiffView(activeChangelogDiff);
    }
  }, [activeChangelogDiff, centerDiffView]);
  return { activeChangelogDiff, setActiveChangelogDiff, diffPan, diffZoom, setDiffZoom, handleDiffMouseDown, handleDiffMouseMove, handleDiffMouseUp, handleDiffWheel, centerDiffView };
}
