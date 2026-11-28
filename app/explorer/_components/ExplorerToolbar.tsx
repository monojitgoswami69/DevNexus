import Link from 'next/link';
import { Search, Bot, ArrowLeft } from 'lucide-react';
import { CoolThemeToggle } from '@/components/ui/cool-theme-toggle';
import { motion, AnimatePresence } from 'framer-motion';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';

export function ExplorerToolbar({ graphLoadError, hideGraph, isChatOpen, setIsChatOpen, chatWidth, searchQuery, setSearchQuery, handleSearchSubmit }: Pick<ExplorerModel, 'graphLoadError' | 'hideGraph' | 'isChatOpen' | 'setIsChatOpen' | 'chatWidth' | 'searchQuery' | 'setSearchQuery' | 'handleSearchSubmit'>) {
  return (<>
      {/* TOP LEFT UNBOXED SEARCH OVERLAY WITH EXPANDED SOLID BACKDROP */}
      <motion.div
        initial={{ y: -30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="absolute top-6 left-6 z-30 pointer-events-auto bg-[#ECEFF4] dark:bg-[#2E3440] px-3.5 py-2 rounded-2xl flex items-center gap-3"
      >
        <Link
          href="/console"
          title="Back to Console Workspace"
          className="bg-[#E5E9F0] dark:bg-[#3B4252] text-black dark:text-[#ECEFF4] border-2 border-black w-8 h-8 flex items-center justify-center rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
        </Link>

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-3">
          {/* Search Icon */}
          <Search className="w-6 h-6 text-black dark:text-[#ECEFF4] shrink-0 stroke-[2.5]" />

          {/* Typing Underline Line */}
          <div className="border-b-2 border-black dark:border-[#ECEFF4] pb-0.5 w-[220px] sm:w-[280px] focus-within:border-[#9B308F] dark:focus-within:border-[#88C0D0] transition-colors flex items-center">
            <input
              aria-label="Search graph nodes"
              type="text"
              placeholder={hideGraph ? "GRAPH UNAVAILABLE" : "SEARCH GRAPH..."}
              disabled={hideGraph}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-transparent border-none text-xs text-black dark:text-[#ECEFF4] placeholder:text-black/50 dark:placeholder-[#ECEFF4]/50 focus:outline-none w-full font-mono uppercase font-extrabold tracking-wide py-0 pr-0 pl-0.5 disabled:opacity-40"
            />
          </div>

          <AnimatePresence>
            {!hideGraph && searchQuery.trim().length > 0 && (
              <motion.button
                type="submit"
                initial={{ opacity: 0, scale: 0.85, x: -8 }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                exit={{ opacity: 0, scale: 0.85, x: -8 }}
                transition={{ duration: 0.18 }}
                className="bg-[#EBCB8B] text-black border-2 border-black px-3.5 py-1 font-mono font-extrabold text-xs uppercase shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer rounded-xl shrink-0"
              >
                Locate Node
              </motion.button>
            )}
          </AnimatePresence>
        </form>
      </motion.div>

      {graphLoadError && (
        <div className="absolute top-20 left-6 z-30 max-w-[min(32rem,calc(100vw-3rem))] bg-[#BF616A] text-white border-2 border-black rounded-xl px-3 py-2 shadow-neo-sm text-xs font-bold">
          {graphLoadError}
        </div>
      )}

      {/* TOP RIGHT HEADER OVERLAY (THEME TOGGLE & CHATBOT BUTTON) */}
      <motion.div
        initial={{ y: -50, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], delay: 0.05 }}
        style={{ right: `${isChatOpen ? chatWidth + 24 : 24}px` }}
        className="absolute top-6 z-30 flex items-center gap-3 transition-[right] duration-200 ease-out"
      >
        <CoolThemeToggle size="md" />

        <AnimatePresence>
          {!isChatOpen && (
            <motion.button
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setIsChatOpen(true)}
              title="Open DevAtlas Assistant"
              className="bg-[#E5E9F0] dark:bg-[#3B4252] text-black dark:text-[#ECEFF4] border-2 border-black p-2 rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all flex items-center justify-center cursor-pointer shrink-0"
            >
              <Bot className="w-4 h-4 stroke-[2.5]" />
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>
</>);
}
