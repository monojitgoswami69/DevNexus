import { useMemo } from 'react';
import { activePositions, activeStore, getGraphEdges } from '@/lib/graph/state';
import type { GraphEdge, GraphNode, NodeStore } from '@/lib/graphStore';
import type { ChangelogDiffData } from '@/lib/chatContract';
import { ZoomIn, ZoomOut, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';
import { renderNodeBackdropMask, renderNodeShape } from '@/app/explorer/_components/NodeGlyph';

const MAX_PREVIEW_NODES = 160;
const MAX_PREVIEW_EDGES = 320;
const MAX_BYPASS_EDGES = 96;

function collectBypassEdges(edges: GraphEdge[], removed: Set<string>, visible?: Set<string>) {
  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, value: string) => {
    let set = map.get(key);
    if (!set) map.set(key, set = new Set());
    set.add(value);
  };

  for (const { source, target } of edges) {
    if (!removed.has(source) && removed.has(target)) add(incoming, target, source);
    if (removed.has(source)) add(outgoing, source, target);
  }

  const bypassEdges = new Map<string, { id: string; source: string; target: string }>();
  let bypassLimited = false;
  for (const [startRemoved, sources] of incoming) {
    const seenRemoved = new Set([startRemoved]);
    const queue = [startRemoved];
    const survivingTargets = new Set<string>();
    for (const current of queue) {
      for (const next of outgoing.get(current) ?? []) {
        if (removed.has(next)) {
          if (!seenRemoved.has(next)) {
            seenRemoved.add(next);
            queue.push(next);
          }
        } else {
          survivingTargets.add(next);
        }
      }
    }
    for (const source of sources) {
      for (const target of survivingTargets) {
        if (source === target) continue;
        if (visible && (!visible.has(source) || !visible.has(target))) {
          bypassLimited = true;
          continue;
        }
        const id = JSON.stringify([source, target]);
        if (bypassEdges.has(id)) continue;
        if (bypassEdges.size === MAX_BYPASS_EDGES) return { bypassEdges: [...bypassEdges.values()], bypassLimited: true };
        bypassEdges.set(id, { id, source, target });
      }
    }
  }
  return { bypassEdges: [...bypassEdges.values()], bypassLimited };
}

function createComparisonPreview(
  diff: ChangelogDiffData,
  store: NodeStore,
  graphEdges: GraphEdge[],
  positions: ReturnType<typeof activePositions>,
  movedNodePositions: ReadonlyMap<string, { x: number; y: number }>,
) {
  const posOf = (id: string) => movedNodePositions.get(id) ?? positions[id];
  const removed = new Set(diff.removed_node_ids);
  const impacted = new Set(diff.impacted_node_ids);
  const modifiedIds = new Set(diff.added_or_modified_nodes.map(node => node.id));
  const isModified = (node: GraphNode) => modifiedIds.has(node.id);
  let nodes = Object.values(store);
  let edges = graphEdges;
  const isScoped = nodes.length > MAX_PREVIEW_NODES || edges.length > MAX_PREVIEW_EDGES;
  let visibleSet: Set<string> | undefined;

  if (isScoped) {
    const changed: string[] = [];
    const impactedNodes: string[] = [];
    for (const node of nodes) {
      if (!posOf(node.id)) continue;
      if (removed.has(node.id) || isModified(node)) {
        if (changed.length < MAX_PREVIEW_NODES) changed.push(node.id);
      } else if (impacted.has(node.id) && impactedNodes.length < MAX_PREVIEW_NODES) {
        impactedNodes.push(node.id);
      }
    }
    const affected = new Set([...changed, ...impactedNodes].slice(0, MAX_PREVIEW_NODES));
    if (!affected.size) return { nodes: [], edges: [], removed, impacted, isModified, isScoped, bypassEdges: [], bypassLimited: false };

    const visible = new Set(affected);
    for (const { source, target } of graphEdges) {
      if (visible.size === MAX_PREVIEW_NODES) break;
      if (affected.has(source) && posOf(target)) visible.add(target);
      else if (affected.has(target) && posOf(source)) visible.add(source);
    }
    visibleSet = visible;
    nodes = [...visible].map(id => store[id]).filter(node => node !== undefined);

    const affectedEdges: GraphEdge[] = [];
    const contextEdges: GraphEdge[] = [];
    for (const edge of graphEdges) {
      if (!visible.has(edge.source) || !visible.has(edge.target)) continue;
      if (affected.has(edge.source) || affected.has(edge.target)) {
        affectedEdges.push(edge);
        if (affectedEdges.length === MAX_PREVIEW_EDGES) break;
      } else if (contextEdges.length < MAX_PREVIEW_EDGES) {
        contextEdges.push(edge);
      }
    }
    edges = [...affectedEdges, ...contextEdges.slice(0, MAX_PREVIEW_EDGES - affectedEdges.length)];
  } else {
    nodes = nodes.filter(node => posOf(node.id));
    edges = graphEdges.filter(edge => posOf(edge.source) && posOf(edge.target));
    visibleSet = new Set(nodes.map(node => node.id));
  }

  return { nodes, edges, removed, impacted, isModified, isScoped, ...collectBypassEdges(graphEdges, removed, visibleSet) };
}

export function ChangelogComparison({ theme, activeChangelogDiff, setActiveChangelogDiff, diffPan, diffZoom, setDiffZoom, handleDiffMouseDown, handleDiffMouseMove, handleDiffMouseUp, handleDiffWheel, centerDiffView, movedNodePositions }: Pick<ExplorerModel, 'theme' | 'activeChangelogDiff' | 'setActiveChangelogDiff' | 'diffPan' | 'diffZoom' | 'setDiffZoom' | 'handleDiffMouseDown' | 'handleDiffMouseMove' | 'handleDiffMouseUp' | 'handleDiffWheel' | 'centerDiffView' | 'movedNodePositions'>) {
  const store = activeStore();
  const graphEdges = getGraphEdges();
  const positions = activePositions();
  const posOf = (id: string) => movedNodePositions.get(id) ?? positions[id];
  const preview = useMemo(() => activeChangelogDiff && createComparisonPreview(activeChangelogDiff, store, graphEdges, positions, movedNodePositions), [activeChangelogDiff, store, graphEdges, positions, movedNodePositions]);

  return (<>
      {/* SIDE-BY-SIDE GRAPH CHANGELOG PREDICTOR DIFF MODAL */}
      <AnimatePresence>
        {activeChangelogDiff && preview && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md p-4 sm:p-6 flex flex-col font-mono text-[#2E3440] dark:text-[#ECEFF4]"
            onClick={() => setActiveChangelogDiff(null)}
          >
            <div
              className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black rounded-3xl shadow-neo-lg flex flex-col w-full h-full overflow-hidden p-4 sm:p-6"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-4 border-b-2 border-black/20 gap-3 shrink-0">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight">PREDICTED GRAPH CHANGELOG</h2>
                      <span className="bg-[#7C3AED] text-white px-2 py-0.5 rounded-lg text-[10px] font-bold">AI SIMULATION</span>
                    </div>
                    <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-bold mt-0.5">
                      {activeChangelogDiff.change_summary}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                  <div className="flex items-center gap-1.5 text-xs font-bold mr-2">
                    <span className="bg-[#FF3366] text-white px-2 py-1 rounded-lg border border-black">
                      -{activeChangelogDiff.removed_node_ids.length} Removed
                    </span>
                    <span className="bg-[#00E676] text-black px-2 py-1 rounded-lg border border-black">
                      +{activeChangelogDiff.added_or_modified_nodes.length} Modified
                    </span>
                    <span className="bg-[#FFE600] text-black px-2 py-1 rounded-lg border border-black">
                      ⚡ {activeChangelogDiff.impacted_node_ids.length} Impacted
                    </span>
                  </div>

                  {/* Sync Viewport Zoom Controls */}
                  <div className="flex items-center gap-1 bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black p-1 rounded-xl shadow-neo-sm">
                    <button
                      onClick={() => setDiffZoom(z => Math.max(z - 0.15, 0.05))}
                      title="Zoom Out"
                      className="p-1 hover:bg-[#D8DEE9] dark:hover:bg-[#4C566A] rounded-lg transition-colors cursor-pointer text-black dark:text-[#ECEFF4]"
                    >
                      <ZoomOut className="w-4 h-4 stroke-[2.5]" />
                    </button>
                    <button
                      onClick={() => centerDiffView(activeChangelogDiff)}
                      title="Center View"
                      className="px-1.5 py-0.5 text-[10px] font-black uppercase hover:bg-[#D8DEE9] dark:hover:bg-[#4C566A] rounded-lg transition-colors cursor-pointer text-black dark:text-[#ECEFF4]"
                    >
                      Center {Math.round(diffZoom * 100)}%
                    </button>
                    <button
                      onClick={() => setDiffZoom(z => Math.min(z + 0.15, 2.5))}
                      title="Zoom In"
                      className="p-1 hover:bg-[#D8DEE9] dark:hover:bg-[#4C566A] rounded-lg transition-colors cursor-pointer text-black dark:text-[#ECEFF4]"
                    >
                      <ZoomIn className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  </div>

                  <button
                    onClick={() => setActiveChangelogDiff(null)}
                    className="bg-[#E5E9F0] dark:bg-[#3B4252] text-black dark:text-[#ECEFF4] border-2 border-black p-2 rounded-xl hover:bg-[#FF3366] hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5 stroke-[2.5]" />
                  </button>
                </div>
              </div>

              {(preview.isScoped || preview.bypassLimited) && (
                <p className="mt-2 text-xs font-bold text-[#4C566A] dark:text-[#D8DEE9]">
                  {preview.isScoped && (preview.nodes.length
                    ? `Changed neighborhood preview · ${preview.nodes.length} nodes · ${preview.edges.length} original connections.`
                    : 'No existing graph nodes match the predicted changes.')}
                  {preview.bypassLimited && ' Some re-routed connections are omitted.'}
                </p>
              )}

              {/* Side-by-Side Dual Viewport Canvases */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 mt-4 min-h-0">
                {/* Left Panel: BEFORE CHANGE (Current Baseline Topology) */}
                <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black rounded-2xl p-3 flex flex-col relative overflow-hidden">
                  <div className="flex items-center justify-between pb-2 border-b border-black/15 dark:border-white/15 shrink-0 z-10">
                    <span className="text-xs font-black uppercase text-black dark:text-[#ECEFF4] flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#5E81AC] inline-block" />
                      BEFORE CHANGE (Current Baseline Topology)
                    </span>
                    <span className="text-[10px] font-bold text-[#4C566A] dark:text-[#D8DEE9]">
                      100% Opacity • All Black Lines
                    </span>
                  </div>

                  <div className="flex-1 relative w-full h-full mt-2">
                    <svg
                      onMouseDown={handleDiffMouseDown}
                      onMouseMove={handleDiffMouseMove}
                      onMouseUp={handleDiffMouseUp}
                      onMouseLeave={handleDiffMouseUp}
                      onWheel={handleDiffWheel}
                      className="w-full h-full bg-grid-pattern rounded-xl border border-black/10 cursor-grab active:cursor-grabbing select-none"
                    >
                      <g transform={`translate(${diffPan.x}, ${diffPan.y}) scale(${diffZoom})`}>
                        {/* Connection Lines in Solid Black */}
                        {preview.edges.map(edge => {
                          const s = posOf(edge.source);
                          const t = posOf(edge.target);
                          if (!s || !t) return null;
                          return (
                            <line
                              key={edge.id}
                              x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                              stroke="#000000"
                              strokeWidth={2}
                              opacity={1}
                            />
                          );
                        })}

                        {preview.nodes.map(node => {
                          const pos = posOf(node.id);
                          if (!pos) return null;
                          return (
                            <g
                              key={node.id}
                              transform={`translate(${pos.x}, ${pos.y})`}
                              style={{ opacity: 1 }}
                            >
                              {renderNodeBackdropMask(node, theme)}
                              {renderNodeShape(node, false)}
                              <text y="38" textAnchor="middle" className="font-extrabold text-[10px] fill-black dark:fill-white font-mono">
                                {node.name}
                              </text>
                            </g>
                          );
                        })}
                      </g>
                    </svg>
                  </div>
                </div>

                {/* Right Panel: AFTER CHANGE (Resultant & Color-Coded Diff) */}
                <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black rounded-2xl p-3 flex flex-col relative overflow-hidden">
                  <div className="flex items-center justify-between pb-2 border-b border-black/15 dark:border-white/15 shrink-0 z-10">
                    <span className="text-xs font-black uppercase text-black dark:text-[#ECEFF4] flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#15803D] animate-pulse inline-block" />
                      AFTER PROPOSED CHANGE (Resultant Topology)
                    </span>
                    <span className="text-[10px] font-bold text-[#4C566A] dark:text-[#D8DEE9]">
                      🔴 Dark Red = Severed • 🟢 Dark Green = Re-routed • 🟡 Deep Yellow = Impacted
                    </span>
                  </div>

                  <div className="flex-1 relative w-full h-full mt-2">
                    <svg
                      onMouseDown={handleDiffMouseDown}
                      onMouseMove={handleDiffMouseMove}
                      onMouseUp={handleDiffMouseUp}
                      onMouseLeave={handleDiffMouseUp}
                      onWheel={handleDiffWheel}
                      className="w-full h-full bg-grid-pattern rounded-xl border border-black/10 cursor-grab active:cursor-grabbing select-none"
                    >
                      <g transform={`translate(${diffPan.x}, ${diffPan.y}) scale(${diffZoom})`}>
                        {/* 1. Remaining Edges + Color-Coded Connection Lines */}
                        {preview.edges.map(edge => {
                          const isRemoved = preview.removed.has(edge.source) || preview.removed.has(edge.target);
                          const isImpacted = preview.impacted.has(edge.source) || preview.impacted.has(edge.target);
                          const s = posOf(edge.source);
                          const t = posOf(edge.target);
                          if (!s || !t) return null;

                          let strokeColor = "#000000";
                          let strokeWidth = 1.5;
                          let strokeDasharray = "none";

                          if (isRemoved) {
                            strokeColor = "#B91C1C"; // Dark Red for severed
                            strokeWidth = 3;
                            strokeDasharray = "4 4";
                          } else if (isImpacted) {
                            strokeColor = "#B45309"; // Deep Contrast Yellow for impacted
                            strokeWidth = 3;
                          }

                          return (
                            <line
                              key={edge.id}
                              x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                              stroke={strokeColor}
                              strokeWidth={strokeWidth}
                              strokeDasharray={strokeDasharray}
                              opacity={1}
                            />
                          );
                        })}

                        {/* 2. Resultant Re-routed Bypass Edges in Dark Green */}
                        {preview.bypassEdges.map(edge => {
                          const s = posOf(edge.source);
                          const t = posOf(edge.target);
                          if (!s || !t) return null;
                          return (
                            <line
                              key={edge.id}
                              x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                              stroke="#15803D" // Dark Green for new bypass
                              strokeWidth="3.5"
                              strokeDasharray="6 6"
                              opacity={1}
                            />
                          );
                        })}

                        {/* 3. Nodes with Color-Coded Circular Highlight Rings */}
                        {preview.nodes.map(node => {
                          const isRemoved = preview.removed.has(node.id);
                          const isModified = preview.isModified(node);
                          const isImpacted = preview.impacted.has(node.id);

                          const pos = posOf(node.id);
                          if (!pos) return null;

                          return (
                            <g
                              key={node.id}
                              transform={`translate(${pos.x}, ${pos.y})`}
                              style={{ opacity: 1 }}
                            >
                              {renderNodeBackdropMask(node, theme)}
                              {renderNodeShape(node, isRemoved || isModified || isImpacted)}

                              {/* Color-Coded Circular Rings Around Affected Nodes */}

                              {/* Dark Red Circular Border for Removed Nodes */}
                              {isRemoved && (
                                <g className="pointer-events-none">
                                  <circle cx="0" cy="0" r="32" fill="rgba(185, 28, 28, 0.15)" stroke="#B91C1C" strokeWidth="4.5" strokeDasharray="4 4" />
                                  <line x1="-20" y1="-20" x2="20" y2="20" stroke="#B91C1C" strokeWidth="4" />
                                </g>
                              )}

                              {/* Dark Green Circular Border for Modified/Added Nodes */}
                              {isModified && (
                                <circle cx="0" cy="0" r="32" fill="rgba(21, 128, 61, 0.15)" stroke="#15803D" strokeWidth="4.5" className="animate-pulse" />
                              )}

                              {/* Deep Yellow Circular Border for Impacted Callers */}
                              {isImpacted && !isRemoved && !isModified && (
                                <circle cx="0" cy="0" r="32" fill="rgba(180, 83, 9, 0.15)" stroke="#B45309" strokeWidth="4.5" />
                              )}

                              <text y="38" textAnchor="middle" className="font-extrabold text-[10px] fill-black dark:fill-white font-mono">
                                {node.name} {isRemoved ? '(REMOVED)' : (isModified ? '(MODIFIED)' : (isImpacted ? '(IMPACTED)' : ''))}
                              </text>
                            </g>
                          );
                        })}
                      </g>
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
</>);
}
