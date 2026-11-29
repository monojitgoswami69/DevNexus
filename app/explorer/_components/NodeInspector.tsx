import { X, GitFork, FileCode, Clock, Sparkles, Cpu } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { AnalysisEvidence } from '@/lib/graph/types';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';
import { GraphListPage } from './GraphListPage';

function Evidence({ evidence }: { evidence: AnalysisEvidence | null }) {
  if (!evidence) return null;
  return <div className="mt-1 border-l-2 border-current/30 pl-2">
    <div className="text-[10px] opacity-75">{evidence.path}:{evidence.line}</div>
    <code className="break-all">{evidence.quote}</code>
  </div>;
}

export function NodeInspector({ setSelectedNodeId, selectedNode, directDependents, directDependencies, centerOnNode, popupScreenPosition, getBadgeColor, snapshot }: Pick<ExplorerModel, 'setSelectedNodeId' | 'selectedNode' | 'directDependents' | 'directDependencies' | 'centerOnNode' | 'popupScreenPosition' | 'getBadgeColor' | 'snapshot'>) {
  const analysis = selectedNode?.metadata?.ai_analysis;
  const coverage = snapshot?.enrichment;
  return (<>
      {/* DOTTED CONNECTOR OVERLAY STARTING FROM NODE CENTER BEHIND NODE LAYER TO POPUP BORDER */}
      {selectedNode && (() => {
        const popupBorderX = popupScreenPosition.left;
        const popupBorderY = popupScreenPosition.top + popupScreenPosition.pointerY;

        return (
          <svg className="fixed inset-0 z-20 pointer-events-none w-full h-full">
            {/* Dotted Connecting Line starting from Center of Node behind node shape */}
            <line
              x1={popupScreenPosition.nodeScreenX}
              y1={popupScreenPosition.nodeScreenY}
              x2={popupBorderX}
              y2={popupBorderY}
              stroke="#EBCB8B"
              strokeWidth="3"
              strokeDasharray="4 4"
            />
            {/* Attachment Dot on Popup Box Border Line Only */}
            <circle cx={popupBorderX} cy={popupBorderY} r="4.5" fill="#EBCB8B" stroke="#000000" strokeWidth="2" />
          </svg>
        );
      })()}

      {/* FLOATING ANCHORED SPEECH-BUBBLE POPUP CARD WITH WORD-WRAP & FRAMER MOTION */}
      <AnimatePresence>
        {selectedNode && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, x: -15 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            exit={{ opacity: 0, scale: 0.92, x: -15 }}
            transition={{ type: 'spring', stiffness: 300, damping: 25 }}
            style={{ left: `${popupScreenPosition.left}px`, top: `${popupScreenPosition.top}px` }}
            className="fixed z-50 w-[calc(100vw-2rem)] sm:w-[420px] bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black shadow-neo-lg rounded-2xl font-mono text-[#2E3440] dark:text-[#ECEFF4]"
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            {/* Speech-Bubble Pointer Arrow */}
            <div
              style={{ top: `${popupScreenPosition.pointerY}px` }}
              className="absolute -left-3.5 w-0 h-0 border-t-8 border-t-transparent border-b-8 border-b-transparent border-r-8 border-r-black pointer-events-none"
            />

            {/* Popup Close Button */}
            <button
              type="button"
              aria-label="Close inspector"
              onClick={() => setSelectedNodeId(null)}
              className="absolute top-4 right-4 p-1.5 bg-[#EBCB8B] text-black border-2 border-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none hover:bg-[#9B308F] hover:text-white transition-all z-10 cursor-pointer rounded-xl"
              title="Close Popup (Esc)"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>

            <div className="max-h-[75vh] sm:max-h-[540px] p-4 sm:p-6 flex flex-col overflow-y-auto overflow-x-hidden clip-scrollbar-corners">
            {/* POPUP CONTENTS (STRICT SCHEMA SPECIFICATION SECTIONS) */}
            <div className="space-y-5">

              {/* 1. NAME + TYPE BADGE */}
              <div className="pr-8">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className={`px-2.5 py-0.5 border-2 border-black text-xs font-black shadow-neo-sm uppercase rounded-lg ${getBadgeColor(selectedNode.type)}`}>
                    {selectedNode.type.toUpperCase()}
                  </span>
                  <span className="text-[10px] font-extrabold text-black dark:text-[#CBD5E1]">{selectedNode.id}</span>
                </div>
                <h2 className="font-extrabold text-xl uppercase tracking-tight font-sans leading-tight text-black dark:text-[#F8FAFC] break-all break-words overflow-wrap-anywhere pr-2">
                  {selectedNode.name}
                </h2>
              </div>

              {/* 2. FILE LOCATION + LINE RANGE */}
              {(selectedNode.file_path || selectedNode.line_range) && (
                <div className="bg-[#ECEFF4] dark:bg-[#1E2536] border-2 border-black p-3.5 shadow-neo-sm space-y-1 text-xs rounded-xl">
                  <div className="flex items-center gap-2 font-extrabold text-[#88C0D0] dark:text-[#00E5FF] text-[11px]">
                    <FileCode className="w-3.5 h-3.5 shrink-0" />
                    <span>LOCATION SPECIFICATION</span>
                  </div>
                  {selectedNode.file_path && (
                    <div className="font-medium text-[11px] break-all break-words">
                      <span className="text-black dark:text-[#CBD5E1]">File: </span>
                      <span className="text-[#88C0D0] dark:text-[#00E5FF] font-bold">{selectedNode.file_path}</span>
                    </div>
                  )}
                  {selectedNode.line_range && (
                    <div className="font-medium text-[11px]">
                      <span className="text-black dark:text-[#CBD5E1]">Lines: </span>
                      <span className="text-[#EBCB8B] font-bold">L{selectedNode.line_range.start} - L{selectedNode.line_range.end}</span>
                    </div>
                  )}
                </div>
              )}

              {/* 3. TYPE-SPECIFIC SCHEMA EXTENSION FIELDS (DISCRIMINATED UNIONS) */}
              <div className="bg-[#ECEFF4] dark:bg-[#1E2536] border-2 border-black p-3.5 shadow-neo-sm space-y-1.5 text-xs rounded-xl">
                <div className="flex items-center gap-2 font-extrabold text-[#D087A0] dark:text-[#FF77A8] text-[11px] border-b border-black/15 dark:border-white/15 pb-1">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>TYPE SPECIFICATION ({selectedNode.type.toUpperCase()})</span>
                </div>

                {selectedNode.type === 'Service' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Language: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold">{selectedNode.language}</span></div>
                    {selectedNode.port && <div><span className="font-bold text-black dark:text-[#CBD5E1]">Port: </span><span className="font-mono text-[#EBCB8B] font-bold">{selectedNode.port}</span></div>}
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Git Repo: </span><span className="font-mono text-[#A3BE8C] dark:text-[#00FF9D] font-bold truncate block">{selectedNode.git_repo}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Function' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Signature: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold block break-all">{selectedNode.signature}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Visibility: </span><span className="font-mono text-[#EBCB8B] font-bold uppercase">{selectedNode.visibility}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Complexity: </span><span className="font-mono text-[#BF616A] dark:text-[#FF5555] font-bold">{selectedNode.complexity}</span></div>
                    {selectedNode.tested_by.length > 0 && (
                      <div>
                        <span className="font-bold text-black dark:text-[#CBD5E1]">Tested By: </span>
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {selectedNode.tested_by.map((testFile, i) => (
                            <span key={i} className="text-[9px] px-1.5 py-0.5 bg-[#E5E9F0] dark:bg-[#0B0F19] border border-black font-mono font-bold rounded text-black dark:text-[#F8FAFC]">{testFile}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {selectedNode.type === 'APIEndpoint' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">HTTP Method: </span><span className="font-mono text-[#EBCB8B] font-bold uppercase">{selectedNode.method}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Route Path: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold">{selectedNode.path}</span></div>
                  </div>
                )}

                {selectedNode.type === 'DBTable' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Engine: </span><span className="font-mono text-[#A3BE8C] dark:text-[#00FF9D] font-bold">{selectedNode.engine}</span></div>
                    <div>
                      <span className="font-bold text-black dark:text-[#CBD5E1]">Columns ({selectedNode.columns.length}): </span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {selectedNode.columns.map((col, i) => (
                          <span key={i} className="text-[9px] px-1.5 py-0.5 bg-[#E5E9F0] dark:bg-[#0B0F19] border border-black font-mono font-bold rounded text-black dark:text-[#F8FAFC]">
                            {col.name}: <span className="text-[#88C0D0] dark:text-[#00E5FF]">{col.data_type}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'Class' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Visibility: </span><span className="font-mono text-[#EBCB8B] font-bold uppercase">{selectedNode.visibility}</span></div>
                    {selectedNode.extends && <div><span className="font-bold text-black dark:text-[#CBD5E1]">Extends: </span><span className="font-mono text-[#D087A0] dark:text-[#FF77A8] font-bold">{selectedNode.extends}</span></div>}
                  </div>
                )}

                {selectedNode.type === 'ExternalPackage' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Package Name: </span><span className="font-mono text-[#5E81AC] dark:text-[#88AACC] font-bold">{selectedNode.package_name}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Version: </span><span className="font-mono text-[#EBCB8B] font-bold">{selectedNode.version}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Registry: </span><span className="font-mono text-[#A3BE8C] dark:text-[#00FF9D] font-bold uppercase">{selectedNode.registry}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Module' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Language: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold">{selectedNode.language}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Imports: </span><span className="font-mono text-[#EBCB8B] font-bold">{selectedNode.importCount}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Exports: </span><span className="font-mono text-[#A3BE8C] dark:text-[#00FF9D] font-bold">{selectedNode.exportCount}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Type' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Kind: </span><span className="font-mono text-[#8FBCBB] dark:text-[#8FBCBB] font-bold uppercase">{selectedNode.kind}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Exported: </span><span className="font-mono text-[#EBCB8B] font-bold">{String(selectedNode.exported)}</span></div>
                    {selectedNode.extendsName && <div><span className="font-bold text-black dark:text-[#CBD5E1]">Extends: </span><span className="font-mono text-[#D087A0] dark:text-[#FF77A8] font-bold">{selectedNode.extendsName}</span></div>}
                  </div>
                )}

                {selectedNode.type === 'Component' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Framework: </span><span className="font-mono text-[#D08770] dark:text-[#FFAB70] font-bold">{selectedNode.framework}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Exported: </span><span className="font-mono text-[#EBCB8B] font-bold">{String(selectedNode.exported)}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Signature: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold block break-all">{selectedNode.signature}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Complexity: </span><span className="font-mono text-[#BF616A] dark:text-[#FF5555] font-bold">{selectedNode.complexity}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Document' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Kind: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold uppercase">{selectedNode.docKind}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Title: </span><span className="font-mono text-[#A3BE8C] dark:text-[#00FF9D] font-bold break-all">{selectedNode.title}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Decision' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Source: </span><span className="font-mono text-[#BF616A] dark:text-[#FF7777] font-bold uppercase">{selectedNode.source}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Decision: </span><span className="font-bold break-all">{selectedNode.title}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Asset' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Asset Kind: </span><span className="font-mono text-[#B48EAD] dark:text-[#C9A0D0] font-bold uppercase">{selectedNode.assetKind}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Author' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Contributor: </span><span className="font-mono text-[#D087A0] dark:text-[#FF77A8] font-bold">{selectedNode.displayName}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Commits: </span><span className="font-mono text-[#EBCB8B] font-bold">{selectedNode.commitCount}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Subsystem' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Label: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold">{selectedNode.label}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Members: </span><span className="font-mono text-[#EBCB8B] font-bold">{selectedNode.memberCount}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Job' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Kind: </span><span className="font-mono text-[#EBCB8B] font-bold uppercase">{selectedNode.jobKind}</span></div>
                    {selectedNode.schedule && <div><span className="font-bold text-black dark:text-[#CBD5E1]">Schedule: </span><span className="font-mono text-[#88C0D0] dark:text-[#00E5FF] font-bold">{selectedNode.schedule}</span></div>}
                  </div>
                )}

                {selectedNode.type === 'Infra' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Kind: </span><span className="font-mono text-[#8FBCBB] font-bold uppercase">{selectedNode.infraKind}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Resources: </span><span className="font-mono text-[#A3BE8C] dark:text-[#00FF9D] font-bold break-all">{selectedNode.resources.join(', ') || 'n/a'}</span></div>
                  </div>
                )}

                {selectedNode.type === 'Package' && (
                  <div className="space-y-1 text-[11px]">
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Manager: </span><span className="font-mono text-[#5E81AC] dark:text-[#88AACC] font-bold uppercase">{selectedNode.manager}</span></div>
                    <div><span className="font-bold text-black dark:text-[#CBD5E1]">Version: </span><span className="font-mono text-[#EBCB8B] font-bold">{selectedNode.version}</span></div>
                  </div>
                )}
              </div>

              {selectedNode.type === 'APIEndpoint' && !selectedNode.direct_dependencies.some(edge => edge.relationship === 'HANDLES') && (
                <p className="text-xs font-medium">Route declared in source. The handler could not be resolved statically.</p>
              )}

              {/* 4. AI CODE ANALYSIS SUMMARY */}
              <div className="bg-[#ECEFF4] dark:bg-[#1E2536] border-2 border-black p-3.5 shadow-neo-sm space-y-1.5 rounded-xl">
                <div className="flex items-center gap-2 font-extrabold text-[#A3BE8C] dark:text-[#00FF9D] text-[11px]">
                  <Cpu className="w-3.5 h-3.5 shrink-0" />
                  <span>AI PURPOSE ANALYSIS</span>
                </div>
                <p className="text-xs font-sans text-black dark:text-[#CBD5E1] leading-relaxed break-words">
                  {analysis?.summary || selectedNode.ai_analysis || 'This node has no saved AI summary. You can still ask the assistant about its graph connections.'}
                </p>
                {!analysis?.summary && !selectedNode.ai_analysis && coverage && (
                  <p className="text-[11px] opacity-75">
                    {coverage.analyzed.toLocaleString()} of {coverage.total.toLocaleString()} nodes analyzed.
                    {coverage.reason && ` ${coverage.reason}.`}
                  </p>
                )}
                {analysis && (analysis.findings.length > 0 || analysis.dependencies.length > 0) && (
                  <details className="text-xs">
                    <summary className="cursor-pointer py-1 font-bold">Findings and dependency usage</summary>
                    <ul className="space-y-2 pt-1">
                      {analysis.findings.map(({ finding, evidence }, index) => <li key={index}>
                        {finding}<Evidence evidence={evidence} />
                      </li>)}
                      {analysis.dependencies.map(({ id, relationship, usage, evidence }) => <li key={id + relationship}>
                        <strong>{directDependencies.find(node => node.id === id)?.name ?? id} · {relationship}</strong>
                        <p>{usage}</p><Evidence evidence={evidence} />
                      </li>)}
                    </ul>
                  </details>
                )}
              </div>

              {/* 5. DIRECT DEPENDENTS */}
              <div className="bg-[#ECEFF4] dark:bg-[#1E2536] border-2 border-black shadow-neo-sm rounded-xl overflow-hidden">
                <h4 className="font-extrabold text-[11px] uppercase tracking-wider text-[#BF616A] dark:text-[#FF5555] flex items-center gap-1.5 font-sans border-b border-black px-3.5 pt-3 pb-1.5">
                  <GitFork className="w-3.5 h-3.5 rotate-180" />
                  <span>Direct Dependents ({directDependents.length})</span>
                </h4>

                <div className="space-y-1.5 max-h-36 overflow-y-auto overflow-x-hidden px-3.5 py-2.5">
                  {directDependents.length > 0 ? (
                    <GraphListPage key={selectedNode.id} items={directDependents}>{page => page.map(dep => (
                      <div
                        key={dep.id}
                        onClick={() => centerOnNode(dep)}
                        className="bg-[#E5E9F0] dark:bg-[#0B0F19] border border-black p-2 hover:bg-[#9B308F] hover:text-white cursor-pointer transition-all drop-shadow-[2px_2px_0px_#000000] flex items-center justify-between text-[11px] rounded-lg"
                      >
                        <span className="font-extrabold uppercase break-all pr-2 text-black dark:text-[#F8FAFC]">{dep.name}</span>
                        <span className="text-[8px] px-1 py-0.5 bg-[#4C566A] dark:bg-[#1E2536] text-white font-bold shrink-0 rounded">{dep.type}</span>
                      </div>
                    ))}</GraphListPage>
                  ) : (
                    <span className="text-xs text-black dark:text-[#CBD5E1] italic text-[10px]">No direct upstream dependents.</span>
                  )}
                </div>
              </div>

              {/* 6. DIRECT DEPENDENCIES */}
              <div className="bg-[#ECEFF4] dark:bg-[#2E3440] border-2 border-black shadow-neo-sm rounded-xl overflow-hidden">
                <h4 className="font-extrabold text-[11px] uppercase tracking-wider text-[#88C0D0] flex items-center gap-1.5 font-sans border-b border-black px-3.5 pt-3 pb-1.5">
                  <GitFork className="w-3.5 h-3.5" />
                  <span>Direct Dependencies ({directDependencies.length})</span>
                </h4>

                <div className="space-y-1.5 max-h-36 overflow-y-auto overflow-x-hidden px-3.5 py-2.5">
                  {directDependencies.length > 0 ? (
                    <GraphListPage key={selectedNode.id} items={directDependencies}>{page => page.map(dep => (
                      <div
                        key={dep.id}
                        onClick={() => centerOnNode(dep)}
                        className="bg-[#E5E9F0] dark:bg-[#3B4252] border border-black p-2 hover:bg-[#9B308F] hover:text-white cursor-pointer transition-all drop-shadow-[2px_2px_0px_#000000] flex items-center justify-between text-[11px] rounded-lg"
                      >
                        <span className="font-extrabold uppercase break-all pr-2">{dep.name}</span>
                        <span className="text-[8px] px-1 py-0.5 bg-[#4C566A] dark:bg-[#1E222A] text-white font-bold shrink-0 rounded">{dep.type}</span>
                      </div>
                    ))}</GraphListPage>
                  ) : (
                    <span className="text-xs text-black dark:text-[#D8DEE9] italic text-[10px]">No downstream dependencies.</span>
                  )}
                </div>
              </div>

              {/* 7. COMMIT HISTORY EVOLUTION */}
              <div className="bg-[#ECEFF4] dark:bg-[#2E3440] border-2 border-black shadow-neo-sm rounded-xl overflow-hidden">
                <h4 className="font-extrabold text-[11px] uppercase tracking-wider text-[#D08770] flex items-center gap-1.5 font-sans border-b border-black px-3.5 pt-3 pb-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Commit Evolution ({selectedNode.commit_history.length})</span>
                </h4>

                <div className="space-y-2 px-3.5 py-2.5 max-h-48 overflow-y-auto overflow-x-hidden">
                  {selectedNode.commit_history.length > 0 ? (
                    <GraphListPage key={selectedNode.id} items={selectedNode.commit_history}>{page => page.map(item => (
                      <div key={item.sha} className="bg-[#E5E9F0] dark:bg-[#3B4252] border border-black p-2.5 space-y-1 drop-shadow-[2px_2px_0px_#000000] text-[11px] rounded-lg overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9px] text-black dark:text-[#D8DEE9] font-bold border-b border-black pb-0.5 min-w-0">
                          <span className="text-[#5E81AC] dark:text-[#88C0D0] font-mono shrink-0" title={item.sha}>
                            {item.sha.slice(0, 7)}
                          </span>
                          <span className="truncate min-w-0" title={`${item.timestamp.split('T')[0]} by ${item.author}`}>
                            {item.timestamp.split('T')[0]} by {item.author}
                          </span>
                        </div>
                        <p className="font-extrabold text-xs text-black dark:text-[#ECEFF4] uppercase font-sans mt-0.5 break-words">
                          "{item.message}"
                        </p>
                        {item.ai_commit_analysis && (
                          <p className="text-[10px] text-black/80 dark:text-[#D8DEE9] font-sans leading-relaxed pt-0.5 break-words italic">
                            💡 {item.ai_commit_analysis}
                          </p>
                        )}
                      </div>
                    ))}</GraphListPage>
                  ) : (
                    <span className="text-xs text-black dark:text-[#D8DEE9] italic text-[10px]">No recent commit history associated.</span>
                  )}
                </div>
              </div>

            </div>
            </div>

          </motion.div>
        )}
      </AnimatePresence>
</>);
}
