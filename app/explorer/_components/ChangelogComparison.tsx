import { useMemo } from 'react';
import { activePositions, activeStore, getGraphEdges } from '@/lib/graph/state';
import type { GraphEdge, GraphNode, NodeStore } from '@/lib/graphStore';
import type { ChangelogDiffData } from '@/lib/chatContract';
import { GRAPH_NODE_TYPES, type NodeType } from '@/shared/graph-types';
import { ZoomIn, ZoomOut, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';
import { renderNodeBackdropMask, renderNodeShape } from '@/app/explorer/_components/NodeGlyph';

const MAX_PREVIEW_NODES = 160;
const MAX_PREVIEW_EDGES = 320;
const MAX_BYPASS_EDGES = 96;
const STRUCTURAL_LABELS = new Set(['CONTAINS', 'PART_OF', 'AUTHORED', 'DOCUMENTS', 'GOVERNS']);

type RenderableDiffNode = Pick<GraphNode, 'id' | 'name' | 'type'>;

function toRenderNode(id: string, name: string, type: string, fallbackType: NodeType = 'Function'): RenderableDiffNode {
  const validType = GRAPH_NODE_TYPES.includes(type as NodeType) ? (type as NodeType) : fallbackType;
  return { id, name, type: validType };
}

function collectBypassEdges(edges: GraphEdge[], removed: Set<string>, excludedBypassSources: Set<string>, visible?: Set<string>) {
  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, value: string) => {
    let set = map.get(key);
    if (!set) map.set(key, set = new Set());
    set.add(value);
  };

  for (const { source, target, label } of edges) {
    if (STRUCTURAL_LABELS.has(label)) continue;
    if (!removed.has(source) && removed.has(target) && !excludedBypassSources.has(target)) add(incoming, target, source);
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
  const basePosOf = (id: string) => movedNodePositions.get(id) ?? positions[id];
  const removed = new Set(diff.removed_node_ids);
  const impacted = new Set(diff.impacted_node_ids);
  const addedNodesList = diff.added_or_modified_nodes.filter(n => n.action === 'added' && !store[n.id]);
  const addedIds = new Set(addedNodesList.map(n => n.id));
  const modifiedNodes = new Map<string, RenderableDiffNode>();
  for (const node of diff.added_or_modified_nodes) {
    const existing = store[node.id];
    if (node.action === 'modified' && existing) {
      const modification = toRenderNode(node.id, node.name || existing.name, node.type, existing.type);
      modifiedNodes.set(node.id, { ...existing, ...modification });
    }
  }
  const splitChildIds = new Set(diff.split_nodes?.flatMap(s => s.into.map(c => c.id)) ?? []);
  const mergeTargetIds = new Set(diff.merged_nodes?.map(m => m.into.id) ?? []);
  const mergedSourceIds = new Set(diff.merged_nodes?.flatMap(m => m.source_ids) ?? []);
  const edgeChanges = diff.edge_changes ?? [];
  const removedEdgeKeys = new Set(edgeChanges.filter(e => e.action === 'removed').map(e => JSON.stringify([e.source, e.target, e.label])));
  const addedEdges = edgeChanges.filter(e => e.action === 'added');

  // Synthesize positions for added/split/merged nodes so they render clearly in the After topology.
  const syntheticPositions = new Map<string, { x: number; y: number }>();
  const syntheticNodes = new Map<string, RenderableDiffNode>();
  for (const node of addedNodesList) {
    syntheticNodes.set(node.id, toRenderNode(node.id, node.name, node.type));
  }
  for (const split of diff.split_nodes ?? []) {
    const center = basePosOf(split.source_id);
    if (!center) continue;
    split.into.forEach((child, idx) => {
      if (!syntheticNodes.has(child.id)) syntheticNodes.set(child.id, toRenderNode(child.id, child.name, child.type));
      const angle = (idx / Math.max(1, split.into.length)) * Math.PI * 2 - Math.PI / 2;
      syntheticPositions.set(child.id, {
        x: Math.round(center.x + Math.cos(angle) * 86),
        y: Math.round(center.y + Math.sin(angle) * 86),
      });
    });
  }
  for (const merge of diff.merged_nodes ?? []) {
    const pts = merge.source_ids.map(id => basePosOf(id)).filter((p): p is { x: number; y: number } => Boolean(p));
    if (!pts.length) continue;
    if (!store[merge.into.id] && !syntheticNodes.has(merge.into.id)) {
      syntheticNodes.set(merge.into.id, toRenderNode(merge.into.id, merge.into.name, merge.into.type));
    }
    if (!basePosOf(merge.into.id)) {
      syntheticPositions.set(merge.into.id, {
        x: Math.round(pts.reduce((s, p) => s + p.x, 0) / pts.length),
        y: Math.round(pts.reduce((s, p) => s + p.y, 0) / pts.length),
      });
    }
  }
  addedNodesList.forEach((node, idx) => {
    if (syntheticPositions.has(node.id)) return;
    const neighborEdge = addedEdges.find(e => (e.source === node.id || e.target === node.id) && basePosOf(e.source === node.id ? e.target : e.source));
    const anchor = neighborEdge
      ? basePosOf(neighborEdge.source === node.id ? neighborEdge.target : neighborEdge.source)
      : undefined;
    if (anchor) {
      syntheticPositions.set(node.id, { x: anchor.x + 110, y: anchor.y + (idx % 3) * 62 - 31 });
      return;
    }
    const existingRefs = [...removed, ...modifiedNodes.keys(), ...impacted].map(id => basePosOf(id)).filter((p): p is { x: number; y: number } => Boolean(p));
    const cx = existingRefs.length ? Math.round(existingRefs.reduce((s, p) => s + p.x, 0) / existingRefs.length) : 420;
    const cy = existingRefs.length ? Math.round(existingRefs.reduce((s, p) => s + p.y, 0) / existingRefs.length) : 280;
    syntheticPositions.set(node.id, { x: cx + 115 + (idx % 3) * 75, y: cy - 45 + Math.floor(idx / 3) * 70 });
  });

  const posOf = (id: string) => basePosOf(id) ?? syntheticPositions.get(id);
  let nodes = Object.values(store);
  let edges = graphEdges;
  const isScoped = nodes.length > MAX_PREVIEW_NODES || edges.length > MAX_PREVIEW_EDGES;
  let visibleSet: Set<string> | undefined;

  if (isScoped) {
    const changed: string[] = [];
    const impactedNodes: string[] = [];
    const edgeEndpoints = new Set(edgeChanges.flatMap(e => [e.source, e.target]));
    for (const node of nodes) {
      if (!posOf(node.id)) continue;
      if (removed.has(node.id) || modifiedNodes.has(node.id) || edgeEndpoints.has(node.id)) {
        if (changed.length < MAX_PREVIEW_NODES) changed.push(node.id);
      } else if (impacted.has(node.id) && impactedNodes.length < MAX_PREVIEW_NODES) {
        impactedNodes.push(node.id);
      }
    }
    const affected = new Set([...changed, ...impactedNodes].slice(0, MAX_PREVIEW_NODES));
    if (!affected.size && !syntheticNodes.size) {
      return {
        nodes: [], addedNodes: [] as RenderableDiffNode[], edges: [], removed, impacted, addedIds, splitChildIds, mergeTargetIds,
        removedEdgeKeys, addedEdges: [] as typeof addedEdges, modifiedNodes, isScoped, posOf, bypassEdges: [], bypassLimited: false,
      };
    }

    const visible = new Set(affected);
    for (const { source, target } of graphEdges) {
      if (visible.size === MAX_PREVIEW_NODES) break;
      if (affected.has(source) && posOf(target)) visible.add(target);
      else if (affected.has(target) && posOf(source)) visible.add(source);
    }
    visibleSet = new Set([...visible, ...syntheticNodes.keys()]);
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
    visibleSet = new Set([...nodes.map(node => node.id), ...syntheticNodes.keys()]);
  }

  return {
    nodes,
    addedNodes: [...syntheticNodes.values()].filter(n => posOf(n.id)),
    edges,
    removed,
    impacted,
    addedIds,
    splitChildIds,
    mergeTargetIds,
    removedEdgeKeys,
    addedEdges: addedEdges.filter(e => visibleSet?.has(e.source) && visibleSet?.has(e.target) && posOf(e.source) && posOf(e.target)),
    modifiedNodes,
    isScoped,
    posOf,
    ...collectBypassEdges(graphEdges, removed, mergedSourceIds, visibleSet),
  };
}

export function ChangelogComparison({ theme, activeChangelogDiff, setActiveChangelogDiff, diffPan, diffZoom, setDiffZoom, handleDiffMouseDown, handleDiffMouseMove, handleDiffMouseUp, handleDiffWheel, centerDiffView, movedNodePositions }: Pick<ExplorerModel, 'theme' | 'activeChangelogDiff' | 'setActiveChangelogDiff' | 'diffPan' | 'diffZoom' | 'setDiffZoom' | 'handleDiffMouseDown' | 'handleDiffMouseMove' | 'handleDiffMouseUp' | 'handleDiffWheel' | 'centerDiffView' | 'movedNodePositions'>) {
  const store = activeStore();
  const graphEdges = getGraphEdges();
  const positions = activePositions();
  const preview = useMemo(() => activeChangelogDiff && createComparisonPreview(activeChangelogDiff, store, graphEdges, positions, movedNodePositions), [activeChangelogDiff, store, graphEdges, positions, movedNodePositions]);
  const posOf = (id: string) => preview?.posOf(id) ?? movedNodePositions.get(id) ?? positions[id];
  const addedEdgeCount = activeChangelogDiff?.edge_changes?.filter(e => e.action === 'added').length ?? 0;
  const removedEdgeCount = activeChangelogDiff?.edge_changes?.filter(e => e.action === 'removed').length ?? 0;
  const cycleCount = activeChangelogDiff?.introduced_cycles?.length ?? 0;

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
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold mr-2">
                    <span className="bg-[#FF3366] text-white px-2 py-1 rounded-lg border border-black">
                      -{activeChangelogDiff.removed_node_ids.filter(id => Boolean(store[id])).length} Removed
                    </span>
                    <span className="bg-[#00E676] text-black px-2 py-1 rounded-lg border border-black">
                      +{activeChangelogDiff.added_or_modified_nodes.filter(n => n.action === 'added').length} Added / ~{activeChangelogDiff.added_or_modified_nodes.filter(n => n.action === 'modified').length} Modified
                    </span>
                    {(addedEdgeCount > 0 || removedEdgeCount > 0) && (
                      <span className="bg-[#88C0D0] text-black px-2 py-1 rounded-lg border border-black">
                        +{addedEdgeCount}/-{removedEdgeCount} Edges
                      </span>
                    )}
                    <span className="bg-[#FFE600] text-black px-2 py-1 rounded-lg border border-black">
                      ⚡ {activeChangelogDiff.impacted_node_ids.filter(id => Boolean(store[id]) && !preview.removed.has(id)).length} Impacted
                    </span>
                    {cycleCount > 0 && (
                      <span className="bg-[#BF616A] text-white px-2 py-1 rounded-lg border border-black">
                        ⚠ {cycleCount} Cycle{cycleCount > 1 ? 's' : ''}
                      </span>
                    )}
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
                          const isRemoved = preview.removed.has(edge.source)
                            || preview.removed.has(edge.target)
                            || preview.removedEdgeKeys.has(JSON.stringify([edge.source, edge.target, edge.label]));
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

                        {/* 2. Resultant Re-routed Bypass Edges + Newly Added Dependencies in Dark Green */}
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
                        {preview.addedEdges.map((edge, idx) => {
                          const s = posOf(edge.source);
                          const t = posOf(edge.target);
                          if (!s || !t) return null;
                          return (
                            <line
                              key={`added-edge-${edge.source}-${edge.target}-${edge.label}-${idx}`}
                              x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                              stroke="#15803D"
                              strokeWidth="3.5"
                              strokeDasharray="6 4"
                              opacity={1}
                            />
                          );
                        })}

                        {/* 3. Baseline Nodes + Synthetic Newly Added/Split/Merged Nodes */}
                        {[...preview.nodes, ...preview.addedNodes].map(originalNode => {
                          const modifiedNode = preview.modifiedNodes.get(originalNode.id);
                          const node = modifiedNode ?? originalNode;
                          const isRemoved = preview.removed.has(node.id);
                          const isAdded = preview.addedIds.has(node.id);
                          const isSplitChild = preview.splitChildIds.has(node.id);
                          const isMergeTarget = preview.mergeTargetIds.has(node.id);
                          const isModified = Boolean(modifiedNode);
                          const isImpacted = preview.impacted.has(node.id);
                          const tag = isRemoved
                            ? ' (REMOVED)'
                            : isSplitChild
                              ? ' (SPLIT)'
                              : isMergeTarget
                                ? ' (MERGED)'
                                : isAdded
                                  ? ' (ADDED)'
                                  : isModified
                                    ? ' (MODIFIED)'
                                    : isImpacted
                                      ? ' (IMPACTED)'
                                      : '';

                          const pos = posOf(node.id);
                          if (!pos) return null;

                          return (
                            <g
                              key={node.id}
                              transform={`translate(${pos.x}, ${pos.y})`}
                              style={{ opacity: 1 }}
                            >
                              {renderNodeBackdropMask(node, theme)}
                              {renderNodeShape(node, isRemoved || isAdded || isModified || isImpacted)}

                              {/* Color-Coded Circular Rings Around Affected Nodes */}

                              {/* Dark Red Circular Border for Removed Nodes */}
                              {isRemoved && (
                                <g className="pointer-events-none">
                                  <circle cx="0" cy="0" r="32" fill="rgba(185, 28, 28, 0.15)" stroke="#B91C1C" strokeWidth="4.5" strokeDasharray="4 4" />
                                  <line x1="-20" y1="-20" x2="20" y2="20" stroke="#B91C1C" strokeWidth="4" />
                                </g>
                              )}

                              {/* Dark Green Circular Border for Added / Split / Merged / Modified Nodes */}
                              {(isAdded || isModified) && !isRemoved && (
                                <circle cx="0" cy="0" r="32" fill="rgba(21, 128, 61, 0.16)" stroke="#15803D" strokeWidth="4.5" strokeDasharray={isAdded ? "5 3" : undefined} className="animate-pulse" />
                              )}

                              {/* Deep Yellow Circular Border for Impacted Callers */}
                              {isImpacted && !isRemoved && !isAdded && !isModified && (
                                <circle cx="0" cy="0" r="32" fill="rgba(180, 83, 9, 0.15)" stroke="#B45309" strokeWidth="4.5" />
                              )}

                              <text y="38" textAnchor="middle" className="font-extrabold text-[10px] fill-black dark:fill-white font-mono">
                                {node.name}{tag}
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
