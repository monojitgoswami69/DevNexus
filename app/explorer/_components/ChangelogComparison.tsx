import { nodeStore, initialGraphEdges, renderNodePositions } from '@/lib/graphStore';
import { ZoomIn, ZoomOut, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';
import { renderNodeBackdropMask, renderNodeShape } from '@/app/explorer/_components/NodeGlyph';

export function ChangelogComparison({ theme, activeChangelogDiff, setActiveChangelogDiff, diffPan, diffZoom, setDiffZoom, handleDiffMouseDown, handleDiffMouseMove, handleDiffMouseUp, handleDiffWheel, centerDiffView }: Pick<ExplorerModel, 'theme' | 'activeChangelogDiff' | 'setActiveChangelogDiff' | 'diffPan' | 'diffZoom' | 'setDiffZoom' | 'handleDiffMouseDown' | 'handleDiffMouseMove' | 'handleDiffMouseUp' | 'handleDiffWheel' | 'centerDiffView'>) {
  return (<>
      {/* SIDE-BY-SIDE GRAPH CHANGELOG PREDICTOR DIFF MODAL */}
      <AnimatePresence>
        {activeChangelogDiff && (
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
                      onClick={() => setDiffZoom(z => Math.max(z - 0.15, 0.3))}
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
                        {initialGraphEdges.map(edge => {
                          const s = renderNodePositions[edge.source];
                          const t = renderNodePositions[edge.target];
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

                        {/* All Nodes at 100% Opacity */}
                        {Object.values(nodeStore).map(node => {
                          const pos = renderNodePositions[node.id];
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
                        {initialGraphEdges.map(edge => {
                          const isRemoved = activeChangelogDiff.removed_node_ids.includes(edge.source) || activeChangelogDiff.removed_node_ids.includes(edge.target);
                          const isImpacted = activeChangelogDiff.impacted_node_ids.includes(edge.source) || activeChangelogDiff.impacted_node_ids.includes(edge.target);
                          const s = renderNodePositions[edge.source];
                          const t = renderNodePositions[edge.target];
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
                        {(() => {
                          const bypassEdges: { id: string; x1: number; y1: number; x2: number; y2: number }[] = [];
                          activeChangelogDiff.removed_node_ids.forEach(removedId => {
                            const incomingSources = initialGraphEdges.filter(e => e.target === removedId).map(e => e.source);
                            const outgoingTargets = initialGraphEdges.filter(e => e.source === removedId).map(e => e.target);

                            incomingSources.forEach(src => {
                              outgoingTargets.forEach(tgt => {
                                if (src !== tgt && !activeChangelogDiff.removed_node_ids.includes(tgt)) {
                                  const s = renderNodePositions[src];
                                  const t = renderNodePositions[tgt];
                                  if (s && t) {
                                    bypassEdges.push({ id: `bypass-${src}-${tgt}`, x1: s.x, y1: s.y, x2: t.x, y2: t.y });
                                  }
                                }
                              });
                            });
                          });

                          return bypassEdges.map(b => (
                            <line
                              key={b.id}
                              x1={b.x1} y1={b.y1} x2={b.x2} y2={b.y2}
                              stroke="#15803D" // Dark Green for new bypass
                              strokeWidth="3.5"
                              strokeDasharray="6 6"
                              opacity={1}
                            />
                          ));
                        })()}

                        {/* 3. All Nodes at 100% Opacity with Color-Coded Circular Highlight Rings */}
                        {Object.values(nodeStore).map(node => {
                          const isRemoved = activeChangelogDiff.removed_node_ids.includes(node.id);
                          const isModified = activeChangelogDiff.added_or_modified_nodes.some(n => n.id === node.id || n.name === node.name);
                          const isImpacted = activeChangelogDiff.impacted_node_ids.includes(node.id);

                          const pos = renderNodePositions[node.id];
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
