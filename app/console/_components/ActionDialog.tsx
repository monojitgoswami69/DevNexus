import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, Check, X } from 'lucide-react';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';

export function ActionDialog({ repos, activeActionDialog, setActiveActionDialog, handleStopIndexing, handleReindex, handleDeleteRepo }: Pick<ConsoleModel, 'repos' | 'activeActionDialog' | 'setActiveActionDialog' | 'handleStopIndexing' | 'handleReindex' | 'handleDeleteRepo'>) {
  return (<>
      {/* ================= SECTION 6: INDEPENDENT ACTION DIALOG (OUTSIDE TABLE) ================= */}
      <AnimatePresence>
        {activeActionDialog && (
          <>
            <div
              className="fixed inset-0 z-50 bg-black/10 cursor-default"
              onClick={() => setActiveActionDialog(null)}
            />

            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 5 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 5 }}
              transition={{ duration: 0.15 }}
              style={{
                position: 'fixed',
                top: activeActionDialog.targetRect ? `${Math.max(16, activeActionDialog.targetRect.top - 68)}px` : '50%',
                left: activeActionDialog.targetRect ? `${Math.max(16, Math.min(window.innerWidth - 290, activeActionDialog.targetRect.right - 170))}px` : '50%',
              }}
              className="z-50 bg-white dark:bg-[#3B4252] border-2 border-black p-3.5 rounded-2xl shadow-neo-lg w-72 text-left font-mono"
            >
              {activeActionDialog.type === 'info' ? (
                /* FAILURE LOG DIALOG */
                <div className="space-y-2">
                  <div className="flex items-center justify-between border-b-2 border-black pb-1.5">
                    <span className="text-[11px] font-black uppercase text-[#BF616A] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Failure Log
                    </span>
                    <button
                      onClick={() => setActiveActionDialog(null)}
                      className="text-black dark:text-white hover:text-[#BF616A] p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>
                  </div>
                  <p className="text-[11px] font-bold text-[#BF616A] leading-normal bg-[#BF616A]/10 border border-[#BF616A] p-2 rounded-lg break-words">
                    {activeActionDialog.errorMessage}
                  </p>
                </div>
              ) : (
                /* REINDEX OR DELETE CONFIRMATION DIALOG */
                <div className="flex flex-col items-center gap-2.5 text-center">
                  <span className={`text-[12px] font-black uppercase ${activeActionDialog.type === 'delete' ? 'text-[#BF616A]' : 'text-[#2E3440] dark:text-[#ECEFF4]'}`}>
                    Are you sure?
                  </span>
                  <div className="flex items-center gap-3 pt-0.5">
                    {/* Green Checkmark Button */}
                    <button
                      onClick={() => {
                        if (activeActionDialog.type === 'reindex') {
                          const repo = repos.find(r => r.id === activeActionDialog.repoId);
                          if (repo) handleReindex(repo);
                        } else if (activeActionDialog.type === 'stop') {
                          handleStopIndexing(activeActionDialog.repoId, activeActionDialog.repoName);
                        } else {
                          handleDeleteRepo(activeActionDialog.repoId, activeActionDialog.repoName);
                        }
                        setActiveActionDialog(null);
                      }}
                      title="Confirm"
                      className="bg-[#4D7C0F] dark:bg-[#84CC16] text-white border-2 border-black p-1.5 px-3.5 rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all flex items-center justify-center cursor-pointer"
                    >
                      <Check className="w-4 h-4 stroke-[3]" />
                    </button>

                    {/* Red X Button */}
                    <button
                      onClick={() => setActiveActionDialog(null)}
                      title="Cancel"
                      className="bg-[#BF616A] text-white border-2 border-black p-1.5 px-3.5 rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4 stroke-[3]" />
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
</>);
}
