import { useState, useRef, useEffect, useCallback } from 'react';
import { nodeStore, renderNodePositions } from '@/lib/graphStore';
import Lenis from 'lenis';

interface ViewportOptions {
  isMounted: boolean;
  graphVersion: number;
  isChatOpen: boolean;
  chatWidth: number;
  isLegendOpen: boolean;
  selectedNodeId: string | null;
  setSelectedNodeId: (id: string | null) => void;
  setIsChatOpen: (open: boolean) => void;
  setIsLegendOpen: (open: boolean) => void;
}

export function useGraphViewport({ isMounted, graphVersion, isChatOpen, chatWidth, selectedNodeId, setSelectedNodeId, isLegendOpen, setIsLegendOpen, setIsChatOpen }: ViewportOptions) {
  const [searchQuery, setSearchQuery] = useState('');
  const [zoomScale, setZoomScale] = useState(0.48);
  const [panPosition, setPanPosition] = useState({ x: 190, y: 130 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [isInitialMounting, setIsInitialMounting] = useState(true);
  const [isWheelScrolling, setIsWheelScrolling] = useState(false);

  const wheelTimerRef = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Sync refs to prevent listener thrashing
  const panRef = useRef(panPosition);
  const zoomRef = useRef(zoomScale);
  const selectedNodeIdRef = useRef(selectedNodeId);

  useEffect(() => {
    panRef.current = panPosition;
    zoomRef.current = zoomScale;
    selectedNodeIdRef.current = selectedNodeId;
  }, [panPosition, zoomScale, selectedNodeId]);

  useEffect(() => {
    if (!isMounted) return;
    try {
      // Clear stale localStorage values that may have 'true' from before defaults changed
      const storedLegend = localStorage.getItem('devgraph_legend_open');
      if (storedLegend !== null) {
        setIsLegendOpen(storedLegend === 'true');
      } else {
        setIsLegendOpen(false);
      }
      const storedChat = localStorage.getItem('devgraph_chat_open');
      if (storedChat !== null) {
        setIsChatOpen(storedChat === 'true');
      } else {
        setIsChatOpen(false);
      }
    } catch {
      // Ignore localStorage errors
    }
  }, [isMounted, setIsChatOpen, setIsLegendOpen]);

  useEffect(() => {
    if (!isMounted) return;
    try {
      localStorage.setItem('devgraph_chat_open', String(isChatOpen));
    } catch {
      // Ignore localStorage errors
    }
  }, [isMounted, isChatOpen]);

  useEffect(() => {
    if (!isMounted) return;
    try {
      localStorage.setItem('devgraph_legend_open', String(isLegendOpen));
    } catch {
      // Ignore localStorage errors
    }
  }, [isMounted, isLegendOpen]);

  useEffect(() => {
    if (!isMounted) return;
    try {
      localStorage.setItem('devgraph_zoom_scale', String(zoomScale));
    } catch {
      // Ignore localStorage errors
    }
  }, [isMounted, zoomScale]);

  // Compute centered pan & zoom using actual DOM measurements
  const calculateInitialCenter = useCallback((customZoom?: number) => {
    const nodes = Object.values(nodeStore);
    if (!nodes.length) return;

    const xs = nodes.map(n => (renderNodePositions[n.id]?.x || 0));
    const ys = nodes.map(n => (renderNodePositions[n.id]?.y || 0));
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const graphCenterX = (minX + maxX) / 2;
    const graphCenterY = (minY + maxY) / 2;

    // Use actual DOM element dimensions — guaranteed correct on client
    const winWidth = window.innerWidth;
    const winHeight = window.innerHeight;
    const availableWidth = isChatOpen ? winWidth - chatWidth : winWidth;

    const graphWidth = maxX - minX + 240;
    const graphHeight = maxY - minY + 220;
    const scaleX = availableWidth / graphWidth;
    const scaleY = (winHeight - 160) / graphHeight;
    const idealZoom = Math.min(Math.max(Math.min(scaleX, scaleY), 0.42), 0.65);

    let savedZoom: number | undefined;
    if (typeof window !== 'undefined' && customZoom === undefined) {
      try {
        const stored = localStorage.getItem('devgraph_zoom_scale');
        if (stored) {
          const parsed = parseFloat(stored);
          if (!isNaN(parsed) && parsed >= 0.4 && parsed <= 2.5) {
            savedZoom = parsed;
          }
        }
      } catch {
        // Ignore
      }
    }

    const currentZoom = customZoom !== undefined ? customZoom : (savedZoom !== undefined ? savedZoom : idealZoom);

    const initialPanX = (availableWidth / 2) - graphCenterX * currentZoom;
    const initialPanY = (winHeight / 2 - 25) - graphCenterY * currentZoom;

    setPanPosition({ x: initialPanX, y: initialPanY });
    setZoomScale(currentZoom);
  }, [isChatOpen, chatWidth]);

  // Smooth Viewport-Anchored Button Zooming Helper
  const handleZoomStep = (delta: number) => {
    const winWidth = typeof window !== 'undefined' ? window.innerWidth : 1470;
    const winHeight = typeof window !== 'undefined' ? window.innerHeight : 836;
    const availableWidth = isChatOpen ? winWidth - chatWidth : winWidth;

    const centerX = availableWidth / 2;
    const centerY = winHeight / 2;

    const currentZoom = zoomRef.current;
    const newZoom = Math.min(Math.max(currentZoom + delta, 0.4), 2.5);

    const newPanX = centerX - (centerX - panRef.current.x) * (newZoom / currentZoom);
    const newPanY = centerY - (centerY - panRef.current.y) * (newZoom / currentZoom);

    setZoomScale(newZoom);
    setPanPosition({ x: newPanX, y: newPanY });
  };

  // Center graph on mount & window resize — only runs on client
  useEffect(() => {
    if (!isMounted) return;

    calculateInitialCenter();

    // Disable CSS transition during initial load to prevent downward bounce
    const timer = setTimeout(() => {
      setIsInitialMounting(false);
    }, 100);

    const handleResize = () => calculateInitialCenter();
    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, [isMounted, calculateInitialCenter, graphVersion]);

  // Lenis Smooth Scroll Engine Initialization
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });

    let frame: number;
    function raf(time: number) {
      lenis.raf(time);
      frame = requestAnimationFrame(raf);
    }
    frame = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(frame);
      lenis.destroy();
    };
  }, []);

  // Keyboard shortcut (Escape) to close popup
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedNodeId(null);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [setSelectedNodeId]);

  // Standard Editor-Style Wheel Pan & Zoom Event Listener (BOUND ONCE ON MOUNT)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheelNative = (e: WheelEvent) => {
      const targetEl = e.target as HTMLElement;
      if (targetEl && targetEl.closest('#chatbot-drawer')) {
        return; // Allow native chatbar scrolling
      }

      // If a node popup card is open, do nothing on background canvas wheel events
      if (selectedNodeIdRef.current) {
        return;
      }

      e.preventDefault();

      // Temporarily disable CSS transition during active wheel scroll for 1:1 60-120 FPS hardware acceleration
      setIsWheelScrolling(true);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = setTimeout(() => {
        setIsWheelScrolling(false);
      }, 150);


      const currentZoom = zoomRef.current;
      const currentPan = panRef.current;

      // Cmd/Ctrl + Scroll -> Smooth Cursor-Centered Zoom
      if (e.ctrlKey || e.metaKey) {
        const zoomFactor = e.deltaY < 0 ? 1.03 : 0.97;
        const newZoom = Math.min(Math.max(currentZoom * zoomFactor, 0.4), 2.5);

        // Zoom relative to mouse cursor position
        const rect = container.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const newPanX = mouseX - (mouseX - currentPan.x) * (newZoom / currentZoom);
        const newPanY = mouseY - (mouseY - currentPan.y) * (newZoom / currentZoom);

        setZoomScale(newZoom);
        setPanPosition({ x: newPanX, y: newPanY });
      }
      // Shift + Scroll -> Horizontal Canvas Pan
      else if (e.shiftKey) {
        const delta = e.deltaY || e.deltaX;
        setPanPosition(prev => ({ ...prev, x: prev.x - delta * 0.9 }));
      }
      // Plain 2D Trackpad & Mouse Pan (Dual-Axis Hardware Acceleration)
      else {
        setPanPosition(prev => ({
          x: prev.x - e.deltaX * 0.9,
          y: prev.y - e.deltaY * 0.9
        }));
      }
    };

    container.addEventListener('wheel', handleWheelNative, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheelNative);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    };
  }, []);
  return { searchQuery, setSearchQuery, zoomScale, setZoomScale, panPosition, setPanPosition, isDragging, setIsDragging, dragStart, setDragStart, isInitialMounting, isWheelScrolling, containerRef, calculateInitialCenter, handleZoomStep };
}
