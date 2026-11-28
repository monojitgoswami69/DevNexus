import React, { useState, useEffect, useCallback } from 'react';
import { renderNodePositions } from '@/lib/graphStore';
import type { ChangelogDiffData } from '@/lib/chatEngine';

export function useDiffViewport() {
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
    setDiffZoom(prev => Math.min(Math.max(prev * zoomFactor, 0.3), 2.5));
  };

  const centerDiffView = useCallback((diff: ChangelogDiffData | null) => {
    if (!diff) return;
    const targetIds = new Set([
      ...diff.removed_node_ids,
      ...diff.added_or_modified_nodes.map(node => node.id),
      ...diff.impacted_node_ids,
    ]);
    const targetPositions = [];
    for (const id of targetIds) {
      const point = renderNodePositions[id];
      if (point) targetPositions.push(point);
      if (targetPositions.length === 160) break;
    }

    let avgX = 450;
    let avgY = 300;
    if (targetPositions.length > 0) {
      avgX = targetPositions.reduce((acc, p) => acc + p.x, 0) / targetPositions.length;
      avgY = targetPositions.reduce((acc, p) => acc + p.y, 0) / targetPositions.length;
    }

    const zoom = 0.85;
    setDiffZoom(zoom);
    setDiffPan({ x: Math.round(380 - avgX * zoom), y: Math.round(260 - avgY * zoom) });
  }, []);

  useEffect(() => {
    if (activeChangelogDiff) {
      centerDiffView(activeChangelogDiff);
    }
  }, [activeChangelogDiff, centerDiffView]);
  return { activeChangelogDiff, setActiveChangelogDiff, diffPan, diffZoom, setDiffZoom, handleDiffMouseDown, handleDiffMouseMove, handleDiffMouseUp, handleDiffWheel, centerDiffView };
}
