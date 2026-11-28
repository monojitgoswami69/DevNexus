import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Search, Loader2, X } from 'lucide-react';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';
import { GithubIcon, highlightMatchText } from '@/app/console/_components/format';

export function RepositoryPicker({ session, githubRepos, githubError, isLoadingGithubRepos, setNewRepoUrl, showGithubRepoPicker, setShowGithubRepoPicker, githubSearchQuery, setGithubSearchQuery }: Pick<ConsoleModel, 'session' | 'githubRepos' | 'githubError' | 'isLoadingGithubRepos' | 'setNewRepoUrl' | 'showGithubRepoPicker' | 'setShowGithubRepoPicker' | 'githubSearchQuery' | 'setGithubSearchQuery'>) {
  return (<>
      {/* ================= SECTION 9: GITHUB OAUTH REPO PICKER MODAL ================= */}
      <AnimatePresence>
        {showGithubRepoPicker && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowGithubRepoPicker(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm cursor-default"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-5 sm:p-6 shadow-neo-lg rounded-3xl max-w-xl w-full space-y-4 relative font-mono text-left"
            >
              {/* Top Header Row */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <GithubIcon className="w-5 h-5 text-[#7C3AED] dark:text-[#00E5FF]" />
                  <h3 className="text-base sm:text-lg font-black uppercase tracking-tight text-black dark:text-white">
                    Select From GitHub
                  </h3>
                </div>
                <button
                  onClick={() => setShowGithubRepoPicker(false)}
                  className="w-8 h-8 bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black flex items-center justify-center rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>

              {/* Logged in User Banner */}
              <div className="flex items-center justify-between bg-white dark:bg-[#3B4252] border-2 border-black p-2.5 px-3.5 rounded-xl text-xs shadow-neo-sm">
                <span className="font-extrabold text-black dark:text-white flex items-center gap-2">
                  <GithubIcon className="w-4 h-4 text-black dark:text-white shrink-0" />
                  Logged in as <span className="text-[#7C3AED] dark:text-[#00E5FF] font-black">{String((session?.user as Record<string, unknown>)?.username || session?.user?.name || 'user')}</span>
                </span>
                <span className="text-[10px] font-black uppercase bg-[#4D7C0F] dark:bg-[#84CC16] text-white px-2 py-0.5 rounded-md border border-black shrink-0">
                  Connected
                </span>
              </div>

              {/* Search Bar */}
              <div className="relative">
                <input
                  type="text"
                  value={githubSearchQuery}
                  onChange={(e) => setGithubSearchQuery(e.target.value)}
                  placeholder="Search GitHub repositories..."
                  className="w-full bg-white dark:bg-[#3B4252] border-2 border-black p-2 px-3 pl-9 text-xs font-mono font-bold rounded-xl outline-none focus:outline-none focus:ring-0 shadow-neo-sm placeholder:text-black/40 dark:placeholder:text-white/40"
                />
                <Search className="w-4 h-4 text-black/50 dark:text-white/50 absolute left-3 top-2.5" />
              </div>

              {/* Repositories Scrollable List Container */}
              <div className="space-y-2.5 max-h-[260px] overflow-y-auto github-picker-scrollbar p-1.5 pr-3 rounded-2xl">
                {isLoadingGithubRepos ? (
                  <div className="flex items-center justify-center py-8 gap-2 text-xs font-bold text-black/50 dark:text-white/50">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading repositories...
                  </div>
                 ) : githubError ? <p role="alert">{githubError}</p> : githubRepos
                  .filter(r => r.name.toLowerCase().includes(githubSearchQuery.toLowerCase()))
                  .length === 0 ? (
                  <div className="text-center py-8 text-xs font-bold text-black/40 dark:text-white/40">
                    {githubRepos.length === 0 ? 'No repositories found' : 'No matching repositories'}
                  </div>
                ) : githubRepos
                  .filter(r => r.name.toLowerCase().includes(githubSearchQuery.toLowerCase()))
                  .map((ghRepo) => (
                    <div
                      key={ghRepo.name}
                      onClick={() => {
                        setNewRepoUrl(ghRepo.url);
                        setShowGithubRepoPicker(false);
                      }}
                      className="p-3 bg-white dark:bg-[#3B4252] border-2 border-black rounded-xl hover:bg-[#7C3AED]/10 dark:hover:bg-[#7C3AED]/20 transition-all cursor-pointer flex items-center justify-between gap-3 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="font-black text-xs text-black dark:text-white truncate">
                          {highlightMatchText(ghRepo.name, githubSearchQuery)}
                        </div>
                        <div>
                          {ghRepo.private ? (
                            <span className="w-[64px] justify-center text-[9px] font-black uppercase bg-[#FFE600] text-black px-1.5 py-0.5 rounded border border-black inline-flex">
                              Private
                            </span>
                          ) : (
                            <span className="w-[64px] justify-center text-[9px] font-black uppercase bg-[#4D7C0F] text-white px-1.5 py-0.5 rounded border border-black inline-flex">
                              Public
                            </span>
                          )}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#7C3AED] dark:text-[#00E5FF] stroke-[3] shrink-0 ml-1" />
                    </div>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
</>);
}
