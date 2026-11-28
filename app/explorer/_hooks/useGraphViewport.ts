import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activePositions, activeRegions } from '@/lib/graph/state';

interface ViewportOptions {
  isMounted: boolean;
  hideGraph: boolean;
  graphVersion: number;
  isChatOpen: boolean;
  chatWidth: number;
  movedNodePositions: ReadonlyMap<string, Point>;
  isLegendOpen: boolean;
  setSelectedNodeId: (id: string | null) => void;
  setIsChatOpen: (open: boolean) => void;
  setIsLegendOpen: (open: boolean) => void;
}

interface Point {
  x: number;
  y: number;
}

interface ViewportSize {
  width: number;
  height: number;
}

interface Transform {
  zoomScale: number;
  panPosition: Point;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const MAX_ZOOM = 2.5;
const CANVAS_ID = 'graph-canvas';
const ZOOM_STEP = 1.4;
const WHEEL_ZOOM_SPEED = 0.0025;
const PINCH_ZOOM_SPEED = 0.006;
const MAX_WHEEL_ZOOM_STEP = Math.log(1.3);
const TRACKPAD_PAN_IDLE_MS = 120;
const INITIAL_TRANSFORM = { zoomScale: 0.48, panPosition: { x: 190, y: 130 } };

function graphBounds(): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const regions = activeRegions();
  if (regions.length) {
    for (const { x, y, width, height } of regions) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + width);
      maxY = Math.max(maxY, y + height);
    }
  } else {
    for (const { x, y } of Object.values(activePositions())) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

function fitBounds({ minX, minY, maxX, maxY }: Bounds, { width, height }: ViewportSize, maxZoom: number): Transform {
  const sidePadding = Math.min(48, width * 0.1);
  const topPadding = Math.min(112, height * 0.2);
  const bottomPadding = Math.min(48, height * 0.1);
  const zoomScale = Math.min(
    maxZoom,
    (width - 2 * sidePadding) / (maxX - minX + 220),
    (height - topPadding - bottomPadding) / (maxY - minY + 160),
  );
  return {
    zoomScale,
    panPosition: {
      x: width / 2 - (minX + maxX) / 2 * zoomScale,
      y: (height + topPadding - bottomPadding) / 2 - (minY + maxY) / 2 * zoomScale,
    },
  };
}

export function useGraphViewport({
  isMounted, hideGraph, graphVersion, isChatOpen, chatWidth, setSelectedNodeId, isLegendOpen, setIsLegendOpen, setIsChatOpen, movedNodePositions,
}: ViewportOptions) {
  const [searchQuery, setSearchQuery] = useState('');
  const [{ zoomScale, panPosition }, setRenderedTransform] = useState(INITIAL_TRANSFORM);
  const [viewportSize, setViewportSize] = useState<ViewportSize | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef(INITIAL_TRANSFORM);
  const frameRef = useRef<number | null>(null);
  const minZoomRef = useRef(0.002);
  const bounds = useMemo(() => hideGraph ? null : graphBounds(), [graphVersion, hideGraph]);

  const setTransform = useCallback((next: Transform, defer = false) => {
    transformRef.current = next;
    if (!defer) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      setRenderedTransform(next);
      return;
    }
    // Native input updates the transform immediately so successive events compose before React renders.
    if (frameRef.current === null) {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        setRenderedTransform(transformRef.current);
      });
    }
  }, []);

  const panGraphBy = useCallback((x: number, y: number) => {
    if (!x && !y) return;
    const current = transformRef.current;
    setTransform({
      zoomScale: current.zoomScale,
      panPosition: { x: current.panPosition.x + x, y: current.panPosition.y + y },
    }, true);
  }, [setTransform]);

  const zoomAt = useCallback((factor: number, anchor: Point, defer = false) => {
    const current = transformRef.current;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(minZoomRef.current, current.zoomScale * factor));
    if (nextZoom === current.zoomScale) return;

    const ratio = nextZoom / current.zoomScale;
    setTransform({
      zoomScale: nextZoom,
      panPosition: {
        x: anchor.x + (current.panPosition.x - anchor.x) * ratio,
        y: anchor.y + (current.panPosition.y - anchor.y) * ratio,
      },
    }, defer);
  }, [setTransform]);

  useEffect(() => {
    if (!isMounted) return;
    try {
      setIsLegendOpen(localStorage.getItem('devgraph_legend_open') === 'true');
      setIsChatOpen(localStorage.getItem('devgraph_chat_open') === 'true');
    } catch {
      // Ignore localStorage errors.
    }
  }, [isMounted, setIsChatOpen, setIsLegendOpen]);

  useEffect(() => {
    if (!isMounted) return;
    try {
      localStorage.setItem('devgraph_chat_open', String(isChatOpen));
    } catch {
      // Ignore localStorage errors.
    }
  }, [isMounted, isChatOpen]);

  useEffect(() => {
    if (!isMounted) return;
    try {
      localStorage.setItem('devgraph_legend_open', String(isLegendOpen));
    } catch {
      // Ignore localStorage errors.
    }
  }, [isMounted, isLegendOpen]);

  const measureViewport = useCallback(() => {
    const container = containerRef.current;
    return {
      width: Math.max(0, (container?.clientWidth ?? window.innerWidth) - (isChatOpen ? chatWidth : 0)),
      height: container?.clientHeight ?? window.innerHeight,
    };
  }, [isChatOpen, chatWidth]);

  const fitViewport = useCallback((size: ViewportSize) => {
    if (!bounds || !size.width || !size.height) return;
    const extent = { ...bounds };
    for (const { x, y } of movedNodePositions.values()) {
      extent.minX = Math.min(extent.minX, x);
      extent.minY = Math.min(extent.minY, y);
      extent.maxX = Math.max(extent.maxX, x);
      extent.maxY = Math.max(extent.maxY, y);
    }
    const transform = fitBounds(extent, size, 0.8);
    minZoomRef.current = Math.min(0.4, transform.zoomScale / 2);
    setTransform(transform);
  }, [bounds, movedNodePositions, setTransform]);

  const calculateInitialCenter = useCallback(() => {
    setSelectedNodeId(null);
    fitViewport(measureViewport());
  }, [fitViewport, measureViewport, setSelectedNodeId]);

  const centerOnRegion = useCallback((region: Bounds) => {
    const size = measureViewport();
    if (size.width && size.height) setTransform(fitBounds(region, size, 1.1));
  }, [measureViewport, setTransform]);

  const handleZoomStep = useCallback((direction: 1 | -1) => {
    const { width, height } = measureViewport();
    zoomAt(ZOOM_STEP ** direction, { x: width / 2, y: height / 2 });
  }, [measureViewport, zoomAt]);

  const measureRef = useRef(measureViewport);
  const updateViewportSize = useCallback((size: ViewportSize) => {
    setViewportSize(previous => previous?.width === size.width && previous.height === size.height ? previous : size);
  }, []);

  useLayoutEffect(() => {
    measureRef.current = measureViewport;
    if (isMounted) updateViewportSize(measureViewport());
  }, [isMounted, measureViewport, updateViewportSize]);

  useLayoutEffect(() => {
    if (!isMounted) return;
    const size = measureRef.current();
    updateViewportSize(size);
    fitViewport(size);
  }, [isMounted, fitViewport, updateViewportSize]);

  useEffect(() => {
    if (!isMounted) return;
    const onResize = () => updateViewportSize(measureRef.current());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isMounted, updateViewportSize]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedNodeId(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setSelectedNodeId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let lastTrackpadPan = -Infinity;

    const handleWheel = (event: WheelEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLCanvasElement) || target.id !== CANVAS_ID) return;
      event.preventDefault();
      if (target.dataset.nodeDragging === 'true') return;

      const deltaMode = event.deltaMode;
      const unitX = deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : deltaMode === WheelEvent.DOM_DELTA_PAGE ? target.clientWidth : 1;
      const unitY = deltaMode === WheelEvent.DOM_DELTA_PAGE ? target.clientHeight : unitX;
      const deltaX = event.deltaX * unitX;
      const deltaY = event.deltaY * unitY;
      if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || (!deltaX && !deltaY)) return;

      const modifiedZoom = event.ctrlKey || event.metaKey;
      if (!modifiedZoom && event.shiftKey) {
        panGraphBy(-(deltaX || deltaY), 0);
        return;
      }

      const pixelScroll = deltaMode === WheelEvent.DOM_DELTA_PIXEL;
      // Keep panning through the tail of a two-axis trackpad gesture when one axis reaches zero.
      const continuingPan = pixelScroll && event.timeStamp - lastTrackpadPan < TRACKPAD_PAN_IDLE_MS;
      if (!modifiedZoom && (deltaX !== 0 || continuingPan)) {
        if (pixelScroll) lastTrackpadPan = event.timeStamp;
        panGraphBy(-deltaX, -deltaY);
        return;
      }

      lastTrackpadPan = -Infinity;
      const speed = modifiedZoom ? PINCH_ZOOM_SPEED : WHEEL_ZOOM_SPEED;
      const zoomStep = Math.max(-MAX_WHEEL_ZOOM_STEP, Math.min(MAX_WHEEL_ZOOM_STEP, -deltaY * speed));
      const rect = target.getBoundingClientRect();
      zoomAt(Math.exp(zoomStep), { x: event.clientX - rect.left, y: event.clientY - rect.top }, true);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheel);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [panGraphBy, zoomAt]);

  return {
    searchQuery, setSearchQuery, zoomScale, panPosition, viewportSize, setTransform,
    containerRef, calculateInitialCenter, centerOnRegion, handleZoomStep, panGraphBy,
  };
}
