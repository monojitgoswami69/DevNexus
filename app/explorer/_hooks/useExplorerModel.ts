import React, { useState, useMemo, useCallback } from 'react';
import { nodeStore, localFuzzySearch, renderNodePositions } from '@/lib/graphStore';
import type { GraphNode } from '@/lib/graphStore';
import { useTheme } from '@/components/ThemeContext';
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
  const { activeChangelogDiff, setActiveChangelogDiff, diffPan, diffZoom, setDiffZoom, handleDiffMouseDown, handleDiffMouseMove, handleDiffMouseUp, handleDiffWheel, centerDiffView } = useDiffViewport();
  const { searchQuery, setSearchQuery, zoomScale, setZoomScale, panPosition, setPanPosition, isDragging, setIsDragging, dragStart, setDragStart, isInitialMounting, isWheelScrolling, containerRef, calculateInitialCenter, handleZoomStep } = useGraphViewport({ isMounted, graphVersion, isChatOpen, chatWidth, selectedNodeId, setSelectedNodeId, isLegendOpen, setIsLegendOpen, setIsChatOpen });
  // Selected Node Data
  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return nodeStore[selectedNodeId] || null;
  }, [selectedNodeId]);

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

  // Smooth Pan & Zoom on Target Node so (Node + Popup Card) is Net Centered in Visible Viewport
  // Stable via useCallback so memoized node children don't re-render on every parent tick.
  const centerOnNode = useCallback((node: GraphNode) => {
    setSelectedNodeId(node.id);
    const winWidth = typeof window !== 'undefined' ? window.innerWidth : 1470;
    const winHeight = typeof window !== 'undefined' ? window.innerHeight : 836;
    const availableWidth = isChatOpen ? winWidth - chatWidth : winWidth;
    const targetZoom = 1.1;

    const pos = renderNodePositions[node.id] || ORIGIN_POS;

    // Position node at 32% of available canvas width so node + popup card are net centered together
    const targetNodeScreenX = availableWidth * 0.32;
    const targetNodeScreenY = winHeight * 0.48;

    const targetPanX = targetNodeScreenX - pos.x * targetZoom;
    const targetPanY = targetNodeScreenY - pos.y * targetZoom;

    setPanPosition({ x: targetPanX, y: targetPanY });
    setZoomScale(targetZoom);


  }, [isChatOpen, chatWidth, setPanPosition, setZoomScale]);

  // Pure Deterministic Matrix Math for Viewport Screen Coordinates of Selected Node & Anchored Popup Card
  const popupScreenPosition = useMemo(() => {
    if (!selectedNode) return { left: 100, top: 100, pointerY: 40, nodeScreenX: 100, nodeScreenY: 100 };

    const pos = renderNodePositions[selectedNode.id] || { x: 400, y: 300 };
    // The canvas SVG is anchored at the viewport origin (full-screen container,
    // no offset parents), so its bounding-rect left/top are always 0. Reading
    // them via ref during render is both unnecessary and re-render-hostile.
    const svgLeft = 0;
    const svgTop = 0;

    // Exact mathematical center of the node icon in viewport screen pixel coordinates
    const nodeScreenX = svgLeft + panPosition.x + pos.x * zoomScale;
    const nodeScreenY = svgTop + panPosition.y + pos.y * zoomScale;

    const winWidth = typeof window !== 'undefined' ? window.innerWidth : 1470;
    const winHeight = typeof window !== 'undefined' ? window.innerHeight : 836;
    const availableWidth = isChatOpen ? winWidth - chatWidth : winWidth;

    // Fixed +75px offset to the right of node center, clamped within visible canvas bounds
    const preferredLeft = nodeScreenX + 75;
    const left = Math.min(Math.max(20, preferredLeft), Math.max(20, availableWidth - 440));

    // Top position centered relative to node center (-140px offset)
    const preferredTop = nodeScreenY - 140;
    const top = Math.max(20, Math.min(preferredTop, winHeight - 560));

    // Exact connector line target Y on left border of popup card
    const pointerY = Math.max(20, Math.min(nodeScreenY - top, 520));

    return { left, top, pointerY, nodeScreenX, nodeScreenY };
  }, [selectedNode, panPosition, zoomScale, isChatOpen, chatWidth]);

  // Mouse Pan Handlers (Click + Drag)
  const handleMouseDown = (e: React.MouseEvent) => {
    const targetId = (e.target as HTMLElement).id;
    if (targetId === 'canvas-bg' || targetId === 'svg-canvas') {
      setIsDragging(true);
      setDragStart({ x: e.clientX - panPosition.x, y: e.clientY - panPosition.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      setPanPosition({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Search Handler
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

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

  // Calculate Available Canvas Width — only use real window.innerWidth on client
  const availableCanvasWidth = useMemo(() => {
    if (!isMounted) return null; // null = use CSS 100% during SSR
    return isChatOpen ? window.innerWidth - chatWidth : window.innerWidth;
  }, [isMounted, isChatOpen, chatWidth]);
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
    selectedNodeId,
    setSelectedNodeId,
    zoomScale,
    panPosition,
    isDragging,
    isInitialMounting,
    isWheelScrolling,
    centerOnNode,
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
    diffPan,
    diffZoom,
    setDiffZoom,
    handleDiffMouseDown,
    handleDiffMouseMove,
    handleDiffMouseUp,
    handleDiffWheel,
    centerDiffView,
    containerRef,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp
  };
}

export type ExplorerModel = ReturnType<typeof useExplorerModel>;
