import React, { useState, useMemo, useCallback } from 'react';
import { nodeStore, localFuzzySearch, renderNodePositions } from '@/lib/graphStore';
import type { GraphNode } from '@/lib/graphStore';
import { useTheme } from '@/components/ThemeContext';
import type { BlastRadiusData } from '@/lib/chatContract';
import { ORIGIN_POS } from '@/app/explorer/positions';
import { useGraphWorkspace } from '@/app/explorer/_hooks/useGraphWorkspace';
import { useDiffViewport } from '@/app/explorer/_hooks/useDiffViewport';
import { useGraphViewport } from '@/app/explorer/_hooks/useGraphViewport';

export function useExplorerModel() {
  const { theme } = useTheme();

  const { indexId, snapshot, loading, isMounted, graphVersion, graphLoadError, hideGraph } = useGraphWorkspace();
  // Chatbot Panel & Layout State
  const [isChatOpen, setIsChatOpen] = useState(false); // Closed by default
  const [chatWidth, setChatWidth] = useState(380); // Default 380px, resizable 300-600px
  const [isLegendOpen, setIsLegendOpen] = useState(false); // Collapsed by default


  // State — deterministic defaults for SSR hydration match
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeBlastRadius, setActiveBlastRadius] = useState<BlastRadiusData | null>(null);
  const movedNodePositions = useMemo(() => new Map<string, { x: number; y: number }>(), [graphVersion]);
  const { activeChangelogDiff, setActiveChangelogDiff, diffPan, diffZoom, setDiffZoom, handleDiffMouseDown, handleDiffMouseMove, handleDiffMouseUp, handleDiffWheel, centerDiffView } = useDiffViewport(movedNodePositions);

  React.useEffect(() => {
    setSelectedNodeId(null);
    setActiveChangelogDiff(null);
    setActiveBlastRadius(null);
  }, [graphVersion, setActiveChangelogDiff]);
  const {
    searchQuery, setSearchQuery, zoomScale, panPosition, viewportSize, setTransform,
    containerRef, calculateInitialCenter, centerOnRegion, handleZoomStep, panGraphBy,
  } = useGraphViewport({ isMounted, hideGraph, graphVersion, isChatOpen, chatWidth, setSelectedNodeId, isLegendOpen, setIsLegendOpen, setIsChatOpen, movedNodePositions });
  const availableCanvasWidth = viewportSize?.width ?? null;
  const canvasWidth = availableCanvasWidth ?? 1470;
  const canvasHeight = viewportSize?.height ?? 836;
  // Selected Node Data
  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return nodeStore[selectedNodeId] || null;
  }, [selectedNodeId, graphVersion, snapshot]);

  // Direct Dependents (Upstream Callers / Routing API Endpoints)
  const directDependents = useMemo(() => {
    if (!selectedNode) return [];
    return selectedNode.direct_dependents
      .map(dep => nodeStore[dep.id])
      .filter(Boolean) as GraphNode[];
  }, [selectedNode]);

  // Direct Dependencies (Downstream Callees / DB Tables / Classes)
  const directDependencies = useMemo(() => {
    if (!selectedNode) return [];
    return selectedNode.direct_dependencies
      .map(dep => nodeStore[dep.id])
      .filter(Boolean) as GraphNode[];
  }, [selectedNode]);

  // Keep the selected node and its inspector within the visible canvas.
  const centerOnNode = useCallback((node: GraphNode) => {
    setSelectedNodeId(node.id);
    const targetZoom = 1.1;
    const pos = movedNodePositions.get(node.id) ?? renderNodePositions[node.id] ?? ORIGIN_POS;
    setTransform({
      zoomScale: targetZoom,
      panPosition: {
        x: canvasWidth * 0.32 - pos.x * targetZoom,
        y: canvasHeight * 0.48 - pos.y * targetZoom,
      },
    });
  }, [canvasWidth, canvasHeight, setTransform, movedNodePositions]);

  const popupScreenPosition = useMemo(() => {
    if (!selectedNode) return { left: 100, top: 100, pointerY: 40, nodeScreenX: 100, nodeScreenY: 100 };

    const pos = movedNodePositions.get(selectedNode.id) ?? renderNodePositions[selectedNode.id] ?? ORIGIN_POS;
    const nodeScreenX = panPosition.x + pos.x * zoomScale;
    const nodeScreenY = panPosition.y + pos.y * zoomScale;
    const preferredLeft = nodeScreenX + 75;
    const left = Math.min(Math.max(20, preferredLeft), Math.max(20, canvasWidth - 440));
    const preferredTop = nodeScreenY - 140;
    const top = Math.max(20, Math.min(preferredTop, canvasHeight - 560));
    const pointerY = Math.max(20, Math.min(nodeScreenY - top, 520));

    return { left, top, pointerY, nodeScreenX, nodeScreenY };
  }, [selectedNode, panPosition, zoomScale, canvasWidth, canvasHeight, movedNodePositions]);

  // Search Handler
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (hideGraph || !searchQuery.trim()) return;

    const matched = localFuzzySearch(searchQuery);
    if (matched) {
      centerOnNode(matched);
    }
  };

  const getBadgeColor = (type: string) => {
    switch (type) {
      case 'Service': return 'bg-[#B48EAD] text-black';
      case 'Function': return 'bg-[#88C0D0] text-black';
      case 'APIEndpoint': return 'bg-[#EBCB8B] text-black';
      case 'DBTable': return 'bg-[#A3BE8C] text-black';
      case 'Class': return 'bg-[#D087A0] text-black';
      case 'ExternalPackage': return 'bg-[#5E81AC] text-white';
      case 'Module': return 'bg-[#81A1C1] text-black';
      case 'Type': return 'bg-[#8FBCBB] text-black';
      case 'Component': return 'bg-[#D08770] text-black';
      case 'Document': return 'bg-[#ECEFF4] text-black';
      case 'Decision': return 'bg-[#BF616A] text-white';
      case 'Asset': return 'bg-[#B48EAD] text-black';
      case 'Author': return 'bg-[#D087A0] text-black';
      case 'Subsystem': return 'bg-[#4C566A] text-white';
      case 'Job': return 'bg-[#EBCB8B] text-black';
      case 'Infra': return 'bg-[#8FBCBB] text-black';
      case 'Package': return 'bg-[#5E81AC] text-white';
      default: return 'bg-[#4C566A] text-white';
    }
  };

  return {
    indexId,
    loading,
    snapshot,
    graphLoadError,
    graphVersion,
    isChatOpen,
    setIsChatOpen,
    chatWidth,
    searchQuery,
    setSearchQuery,
    handleSearchSubmit,
    theme,
    isMounted,
    hideGraph,
    selectedNodeId: selectedNode?.id ?? null,
    setSelectedNodeId,
    zoomScale,
    panPosition,
    centerOnNode,
    centerOnRegion,
    availableCanvasWidth,
    selectedNode,
    directDependents,
    directDependencies,
    popupScreenPosition,
    getBadgeColor,
    calculateInitialCenter,
    handleZoomStep,
    isLegendOpen,
    setIsLegendOpen,
    setChatWidth,
    setActiveChangelogDiff,
    activeChangelogDiff,
    activeBlastRadius,
    setActiveBlastRadius,
    diffPan,
    diffZoom,
    setDiffZoom,
    handleDiffMouseDown,
    handleDiffMouseMove,
    handleDiffMouseUp,
    handleDiffWheel,
    centerDiffView,
    containerRef,
    panGraphBy,
    movedNodePositions
  };
}

export type ExplorerModel = ReturnType<typeof useExplorerModel>;
