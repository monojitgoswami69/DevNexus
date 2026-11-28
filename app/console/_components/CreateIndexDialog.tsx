import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, AlertTriangle, X } from 'lucide-react';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';
import { GithubIcon } from '@/app/console/_components/format';

export function CreateIndexDialog({ newRepoUrl, setNewRepoUrl, urlError, setUrlError, showCreateModal, setShowCreateModal, isConnectingGithub, canBrowseGithub, handleAddRepo, handleBrowseGithubRepos }: Pick<ConsoleModel, 'newRepoUrl' | 'setNewRepoUrl' | 'urlError' | 'setUrlError' | 'showCreateModal' | 'setShowCreateModal' | 'isConnectingGithub' | 'canBrowseGithub' | 'handleAddRepo' | 'handleBrowseGithubRepos'>) {
  return (<>
      {/* ================= SECTION 7: CREATE NEW REPOSITORY MODAL ================= */}
      <AnimatePresence>
        {showCreateModal && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCreateModal(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm cursor-default"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-6 sm:p-8 shadow-neo-lg rounded-3xl max-w-lg w-full space-y-5 relative font-mono text-left"
            >
              {/* Top Header Row with Title and Close Button */}
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white">
                  Add Repository For Indexing
                </h3>
                <button
                  onClick={() => setShowCreateModal(false)}
                  className="w-8 h-8 bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black flex items-center justify-center rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>

              <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-bold leading-relaxed">
                Paste a GitHub repository URL — or an absolute local directory path (e.g. /Users/you/projects/app) for native analysis without cloning — to extract functions, classes, components, API routes, and database schemas into your knowledge graph.
              </p>

              <form onSubmit={(e) => {
                handleAddRepo(e);
                if (newRepoUrl.trim() && (newRepoUrl.includes('github.com') || newRepoUrl.startsWith('http'))) {
                  setShowCreateModal(false);
                }
              }} className="space-y-4">
                <input
                  type="text"
                  aria-label="Repository URL or local path"
                  value={newRepoUrl}
                  onChange={(e) => {
                    setNewRepoUrl(e.target.value);
                    setUrlError('');
                  }}
                  placeholder="https://github.com/organization/repository-name  |  /absolute/local/path"
                  className="w-full bg-white dark:bg-[#3B4252] text-black dark:text-white border-2 border-black p-3 px-4 text-xs font-mono font-bold rounded-2xl outline-none focus:outline-none focus:ring-0 shadow-neo-sm placeholder:text-black/40 dark:placeholder:text-white/40"
                />

                {urlError && (
                  <p className="text-xs font-bold text-[#BF616A] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{urlError}</span>
                  </p>
                )}

                <div className="flex items-center justify-end gap-3 pt-2">
                  {canBrowseGithub && <button
                    type="button"
                    onClick={handleBrowseGithubRepos}
                    disabled={isConnectingGithub}
                    className="bg-[#ECEFF4] dark:bg-[#3B4252] text-black dark:text-white border-2 border-black px-4 py-2.5 text-xs font-black uppercase shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all rounded-xl flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {isConnectingGithub ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <GithubIcon className="w-3.5 h-3.5" />
                    )}
                    <span>Browse Your Repos</span>
                  </button>}

                  <button
                    type="submit"
                    className="bg-[#FFE600] text-black border-2 border-black px-6 py-2.5 text-xs font-black uppercase shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all rounded-xl shrink-0 cursor-pointer"
                  >
                    Start Indexing
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
</>);
}
