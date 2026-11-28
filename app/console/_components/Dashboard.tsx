import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Search, Info, Square, Key, CheckCircle2, XCircle, Loader2, RefreshCw, Trash2, Share2, ExternalLink, Lock, Globe, LogOut, Plus } from 'lucide-react';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';
import { highlightMatchText } from '@/app/console/_components/format';

export function Dashboard({ user, repos, isLoadingRepos, indexesError, fetchIndexes, showAddMenu, setShowAddMenu, setShowCreateModal, setShowAccessCodeModal, searchQuery, setSearchQuery, statusFilter, setStatusFilter, handleSignOut, handleOpenActionDialog, handleOpenShareModal, filteredRepos }: Pick<ConsoleModel, 'user' | 'repos' | 'indexesError' | 'fetchIndexes' | 'isLoadingRepos' | 'showAddMenu' | 'setShowAddMenu' | 'setShowCreateModal' | 'setShowAccessCodeModal' | 'searchQuery' | 'setSearchQuery' | 'statusFilter' | 'setStatusFilter' | 'handleSignOut' | 'handleOpenActionDialog' | 'handleOpenShareModal' | 'filteredRepos'>) {
  return (<>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-8 space-y-8">

          {/* ================= SECTION 1: ACCOUNT HEADER ================= */}
          <section className="bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black p-6 shadow-neo-lg rounded-3xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              {/* User Avatar */}
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt={user.name} className="w-14 h-14 border-3 border-black rounded-full shrink-0 object-cover" />
              ) : (
                <div className="w-14 h-14 bg-[#7C3AED] text-white border-3 border-black flex items-center justify-center font-black text-xl rounded-full shrink-0">
                  {user.avatarInitials}
                </div>
              )}

                <div>
                  <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight">{user.name}</h1>
                <p className="text-xs font-mono font-bold text-[#4C566A] dark:text-[#D8DEE9] mt-1">
                  <span>{user.username}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 w-full md:w-auto justify-end">
              <button
                onClick={handleSignOut}
                className="bg-[#ECEFF4] dark:bg-[#2E3440] text-black dark:text-white border-2 border-black px-4 py-2 text-xs font-extrabold uppercase shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all flex items-center gap-2 rounded-xl"
              >
                <LogOut className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Sign Out</span>
              </button>
            </div>
          </section>





          {/* ================= SECTION 4: YOUR INDEXES LIST ================= */}
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight">
                    YOUR INDEXES ({indexesError ? 'unavailable' : repos.length})
                  </h2>
                  <div className="relative">
                    <button
                      onClick={() => setShowAddMenu(!showAddMenu)}
                      title="Add Repository or Enter Access Code"
                      className="w-7 h-7 bg-[#FFE600] text-black border-2 border-black rounded-lg flex items-center justify-center shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4 stroke-[3]" />
                    </button>

                    {/* Dropdown Menu - Positioned to the right side */}
                    <AnimatePresence>
                      {showAddMenu && (
                        <>
                          <div
                            className="fixed inset-0 z-40"
                            onClick={() => setShowAddMenu(false)}
                          />
                          <motion.div
                            initial={{ opacity: 0, x: -8, scale: 0.95 }}
                            animate={{ opacity: 1, x: 0, scale: 1 }}
                            exit={{ opacity: 0, x: -8, scale: 0.95 }}
                            transition={{ duration: 0.15 }}
                            className="absolute left-full top-0 ml-2.5 z-50 bg-white dark:bg-[#3B4252] border-2 border-black p-1.5 shadow-neo-lg rounded-2xl w-48 font-mono text-xs space-y-1"
                          >
                            <button
                              onClick={() => {
                                setShowAddMenu(false);
                                setShowCreateModal(true);
                              }}
                              className="w-full px-3 py-2 text-left font-black uppercase text-black dark:text-white hover:bg-[#7C3AED]/15 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                            >
                              <Plus className="w-4 h-4 text-[#7C3AED] stroke-[2.5]" />
                              <span>Create New</span>
                            </button>
                            <button
                              onClick={() => {
                                setShowAddMenu(false);
                                setShowAccessCodeModal(true);
                              }}
                              className="w-full px-3 py-2 text-left font-black uppercase text-black dark:text-white hover:bg-[#7C3AED]/15 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                            >
                              <Key className="w-4 h-4 text-[#4D7C0F] dark:text-[#84CC16] stroke-[2.5]" />
                              <span>Enter Access Code</span>
                            </button>
                          </motion.div>
                        </>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

              {/* Controls: Search & Status Filters */}
              <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                {/* Search input */}
                <div className="relative flex-1 sm:w-52">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search indexes..."
                    className="w-full bg-white dark:bg-[#3B4252] border-2 border-black p-1.5 px-3 pl-8 text-xs font-mono font-bold rounded-xl outline-none focus:outline-none focus:ring-0 focus:border-black"
                  />
                  <Search className="w-3.5 h-3.5 text-black/50 dark:text-white/50 absolute left-2.5 top-2.5" />
                </div>

                {/* Status Filter Buttons */}
                <div className="flex items-center border-2 border-black rounded-xl overflow-hidden text-[10px] font-bold uppercase bg-white dark:bg-[#3B4252]">
                  {(['All', 'Ready', 'Indexing', 'Failed'] as const).map(filter => (
                    <button
                      key={filter}
                      onClick={() => setStatusFilter(filter)}
                      className={`px-2.5 py-1.5 transition-colors ${statusFilter === filter ? 'bg-[#FFE600] text-black font-black' : 'hover:bg-black/10 dark:hover:bg-white/10'}`}
                    >
                      {filter}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Repos Table Container */}
            <div className="overflow-x-auto border-3 border-black rounded-2xl shadow-neo">
              <table className="w-full text-left border-collapse bg-white dark:bg-[#3B4252] text-xs font-mono">
                <thead>
                  <tr className="bg-[#D8DEE9] dark:bg-[#434C5E] border-b-3 border-black uppercase text-[11px] font-black tracking-wide">
                    <th className="p-3.5">Repository Identifier</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5">Last Indexed</th>
                    <th className="p-3.5">Visibility</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-black/20">
                  {isLoadingRepos ? (
                    <tr>
                      <td colSpan={5} className="p-10 text-center text-xs font-bold text-[#4C566A] dark:text-[#D8DEE9]">
                        <div className="flex items-center justify-center gap-3">
                          <Loader2 className="w-5 h-5 animate-spin text-[#7C3AED] dark:text-[#00E5FF]" />
                          <span>Loading your repository indexes...</span>
                        </div>
                      </td>
                    </tr>
                  ) : indexesError ? (
                    <tr><td colSpan={5} role="alert" className="p-8 text-center">
                      {indexesError} <button className="underline" onClick={() => void fetchIndexes()}>Retry</button>
                    </td></tr>
                  ) : filteredRepos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-xs font-bold text-[#4C566A] dark:text-[#D8DEE9]">
                        No repositories found matching your filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredRepos.map(repo => (
                      <tr key={repo.id} className="hover:bg-[#ECEFF4]/60 dark:hover:bg-[#2E3440]/60 transition-colors">
                        {/* Name & URL */}
                        <td className="p-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-sm text-[#2E3440] dark:text-[#ECEFF4]">
                              {highlightMatchText(repo.name, searchQuery)}
                            </span>
                          </div>
                          {repo.url.startsWith('http://') || repo.url.startsWith('https://') ? (
                            <a
                              href={repo.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[10px] text-[#7C3AED] dark:text-[#00E5FF] hover:underline flex items-center gap-1 mt-0.5"
                            >
                              <span>{repo.url}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ) : (
                            <span
                              title={repo.url}
                              className="text-[10px] text-[#4C566A] dark:text-[#D8DEE9] mt-0.5 block truncate max-w-[260px]"
                            >
                              {repo.url}
                            </span>
                          )}
                        </td>

                        {/* Status (2nd Column - Google Cloud Console Circular Indicator) */}
                        <td className="p-3.5 whitespace-nowrap">
                          {repo.status === 'Ready' && (
                            <div title="Ready" className="flex items-center gap-1.5 cursor-help">
                              <CheckCircle2 className="w-5 h-5 text-[#4D7C0F] dark:text-[#84CC16]" />
                              <span>Ready</span>
                            </div>
                          )}
                          {repo.status === 'Failed' && (
                            <div title={`Failed: ${repo.errorMessage || 'Index build error'}`} className="flex items-start gap-1.5">
                              <XCircle className="w-5 h-5 shrink-0 text-[#BF616A]" />
                              <div>
                                <span>{repo.stageLabel ?? 'Failed'}</span>
                                {repo.errorMessage && (
                                  <p className="mt-0.5 max-w-[260px] whitespace-normal text-[10px] text-[#BF616A]">{repo.errorMessage}</p>
                                )}
                              </div>
                            </div>
                          )}
                          {(repo.status === 'Queued' || repo.status === 'Parsing' || repo.status === 'Analyzing') && (
                            <div className="flex items-start gap-2" title={repo.errorMessage}>
                              <Loader2 aria-hidden="true" className="w-5 h-5 animate-spin text-[#00E5FF]" />
                              <div>
                                <p role="status" className="font-bold">{repo.stageLabel ?? (repo.status === 'Analyzing' ? 'AI enrichment' : repo.status)}</p>
                                {repo.status === 'Parsing' && repo.progress !== undefined && (
                                  <p className="mt-0.5 text-[10px] opacity-75">{repo.progress}%</p>
                                )}
                                {repo.status === 'Analyzing' && repo.stageLabel && (
                                  <p className="mt-0.5 text-[10px] opacity-75">{repo.nodesCount}</p>
                                )}
                                {repo.hasGraph && <p className="mt-0.5 text-[10px] text-[#4D7C0F] dark:text-[#84CC16]">Graph available</p>}
                                {repo.errorMessage && <p className="mt-0.5 whitespace-normal text-[10px]">{repo.errorMessage}</p>}
                              </div>
                            </div>
                          )}
                        </td>

                        {/* Last Indexed */}
                        <td className="p-3.5 text-xs font-semibold whitespace-nowrap">
                          {repo.lastIndexed}
                        </td>

                        {/* Visibility Badge */}
                        <td className="p-3.5 whitespace-nowrap">
                          {repo.visibility === 'Public' ? (
                            <span className="w-[76px] justify-center border border-[#4D7C0F] dark:border-[#84CC16] text-[#4D7C0F] dark:text-[#84CC16] text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1.5 shadow-none">
                              <Globe className="w-3 h-3 shrink-0" />
                              <span>Public</span>
                            </span>
                          ) : (
                            <span className="w-[76px] justify-center border border-[#BF616A] text-[#BF616A] text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1.5 shadow-none">
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>Private</span>
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="p-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            {/* Open in Explorer Button */}
                            {(repo.status === 'Ready' || repo.hasGraph) && (
                              <Link
                                href={repo.isDemoRepo ? '/explorer' : `/explorer?index=${encodeURIComponent(repo.id)}`}
                                title="Open in Explorer Workspace"
                                className="bg-white dark:bg-[#2E3440] text-black dark:text-white border border-black p-1 px-2.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition-colors flex items-center gap-1 text-[11px] font-bold uppercase"
                              >
                                <span>Explorer</span>
                                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                              </Link>
                            )}

                            {/* Re-index or Stop Indexing Button */}
                            {repo.status === 'Queued' || repo.status === 'Parsing' || repo.status === 'Analyzing' ? (
                              <button
                                onClick={(e) => handleOpenActionDialog(e, 'stop', repo)}
                                title="Stop Indexing"
                                className="bg-white dark:bg-[#2E3440] text-[#BF616A] border border-black p-1 px-1.5 rounded-lg hover:bg-[#BF616A]/20 transition-colors cursor-pointer"
                              >
                                <Square className="w-3.5 h-3.5 fill-current" />
                              </button>
                            ) : (
                              <button
                                onClick={(e) => handleOpenActionDialog(e, 'reindex', repo)}
                                title="Re-index Repository"
                                className="bg-white dark:bg-[#2E3440] text-black dark:text-white border border-black p-1 px-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Info Button (Only for failed repositories with error logs) */}
                            {repo.errorMessage && (
                              <button
                                onClick={(e) => handleOpenActionDialog(e, 'info', repo)}
                                title="View Error Logs"
                                className="bg-white dark:bg-[#2E3440] text-[#BF616A] border border-black p-1 px-1.5 rounded-lg hover:bg-[#BF616A]/20 transition-colors cursor-pointer"
                              >
                                <Info className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Sharing Button (Only for Ready repositories owned by user) */}
                            {repo.status === 'Ready' && repo.isOwner !== false && (
                              <button
                                onClick={() => handleOpenShareModal(repo)}
                                title="Manage Sharing Permissions"
                                className="bg-white dark:bg-[#2E3440] text-black dark:text-white border border-black p-1 px-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#00E5FF]" />
                              </button>
                            )}

                            {/* Delete Button */}
                            <button
                              onClick={(e) => handleOpenActionDialog(e, 'delete', repo)}
                              title="Delete Repository Entry"
                              className="bg-white dark:bg-[#2E3440] text-[#BF616A] border border-black p-1 px-1.5 rounded-lg hover:bg-[#BF616A]/20 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

        </main>
</>);
}
