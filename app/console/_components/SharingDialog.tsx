import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RefreshCw, Lock, Globe, Copy, Check, X } from 'lucide-react';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';

export function SharingDialog({ activeShareRepo, setActiveShareRepo, initialShareRepo, setInitialShareRepo, copiedCode, copiedAccessCode, handleRegenerateCode, handleToggleVisibility, handleSaveShareSettings, handleCopyLink, handleCopyAccessCode }: Pick<ConsoleModel, 'activeShareRepo' | 'setActiveShareRepo' | 'initialShareRepo' | 'setInitialShareRepo' | 'copiedCode' | 'copiedAccessCode' | 'handleRegenerateCode' | 'handleToggleVisibility' | 'handleSaveShareSettings' | 'handleCopyLink' | 'handleCopyAccessCode'>) {
  return (<>
      {/* ================= SECTION 5: SHARING MANAGER MODAL ================= */}
      <AnimatePresence>
        {activeShareRepo && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setActiveShareRepo(null);
                setInitialShareRepo(null);
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm cursor-default"
          >
            {(() => {
              const isShareChanged = Boolean(
                activeShareRepo &&
                initialShareRepo &&
                (activeShareRepo.visibility !== initialShareRepo.visibility || activeShareRepo.shareCode !== initialShareRepo.shareCode)
              );

              return (
                <motion.div
                  initial={{ scale: 0.94, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.94, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-6 sm:p-8 shadow-neo-lg rounded-3xl max-w-lg w-full space-y-6 relative"
                >
                  {/* Top Header Row with Title and Close Button */}
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white">
                        Sharing Manager
                      </h3>
                      <p className="text-xs font-bold text-[#7C3AED] dark:text-[#00E5FF] truncate mt-0.5">
                        {activeShareRepo.name}
                      </p>
                    </div>

                    <button
                      onClick={() => {
                        setActiveShareRepo(null);
                        setInitialShareRepo(null);
                      }}
                      className="w-8 h-8 bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black flex items-center justify-center rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  </div>

                  {/* Public vs Private Toggle */}
                  <div className="space-y-2">
                    <label className="text-xs font-black uppercase block">Visibility Mode</label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => handleToggleVisibility('Public')}
                        className={`p-3 border-2 border-black rounded-2xl flex flex-col items-start gap-1 text-left transition-all cursor-pointer ${
                          activeShareRepo.visibility === 'Public'
                            ? 'bg-[#4D7C0F] text-white font-black'
                            : 'bg-white dark:bg-[#3B4252] text-black dark:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-extrabold text-xs uppercase">
                          <Globe className="w-4 h-4" /> Public
                        </div>
                        <span className="text-[10px] font-semibold opacity-90 leading-tight">
                          Discoverable by anyone pasting the repo URL.
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleVisibility('Private')}
                        className={`p-3 border-2 border-black rounded-2xl flex flex-col items-start gap-1 text-left transition-all cursor-pointer ${
                          activeShareRepo.visibility === 'Private'
                            ? 'bg-[#FFE600] text-black font-black'
                            : 'bg-white dark:bg-[#3B4252] text-black dark:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-extrabold text-xs uppercase">
                          <Lock className="w-4 h-4" /> Private
                        </div>
                        <span className="text-[10px] font-semibold opacity-90 leading-tight">
                          Only accessible with this exact access code.
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Access Code Box */}
                  <div className="bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black p-4 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase">Access Code</span>
                      <button
                        onClick={handleRegenerateCode}
                        className="text-[10px] font-bold text-[#7C3AED] dark:text-[#00E5FF] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Regenerate Code
                      </button>
                    </div>

                    <div className="bg-white dark:bg-[#2E3440] border-2 border-black p-3 px-4 rounded-xl flex items-center justify-between font-mono gap-2">
                      <div className="flex items-center justify-between flex-1 gap-1 sm:gap-2 text-2xl sm:text-3xl font-black text-[#7C3AED] dark:text-[#FFE600] tracking-tight leading-none">
                        {activeShareRepo.shareCode.split('').map((char, index, arr) => (
                          <React.Fragment key={index}>
                            <span>{char}</span>
                            {index < arr.length - 1 && (
                              <span className="text-black/20 dark:text-white/20 text-sm sm:text-base select-none">•</span>
                            )}
                          </React.Fragment>
                        ))}
                      </div>

                      <button
                        onClick={handleCopyAccessCode}
                        title="Copy Access Code"
                        className="ml-2.5 p-1.5 bg-transparent text-black dark:text-white border-0 rounded-md hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0 flex items-center justify-center cursor-pointer shadow-none"
                      >
                        {copiedAccessCode ? (
                          <Check className="w-4 h-4 text-[#4D7C0F] dark:text-[#84CC16] stroke-[3]" />
                        ) : (
                          <Copy className="w-4 h-4 stroke-[2]" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Full Share Link Box */}
                  <div className="space-y-2">
                    <label className="text-xs font-black uppercase block">Full Shareable Explorer Link</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={`${typeof window !== 'undefined' ? window.location.origin : 'https://devgraph.app'}/explorer?code=${activeShareRepo.shareCode}`}
                        className="w-full bg-white dark:bg-[#3B4252] border-2 border-black p-2.5 text-xs font-mono font-bold rounded-xl outline-none"
                      />
                      <button
                        onClick={handleCopyLink}
                        className="bg-[#FFE600] text-black border-2 border-black p-2.5 px-4 text-xs font-black uppercase shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all rounded-xl flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {copiedCode ? (
                          <>
                            <Check className="w-4 h-4 text-black stroke-[3]" />
                            <span>Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4 stroke-[2.5]" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 text-right">
                    <button
                      type="button"
                      disabled={!isShareChanged}
                      onClick={handleSaveShareSettings}
                      className={`px-6 py-2.5 text-xs font-black uppercase border-2 border-black rounded-xl transition-all ${
                        isShareChanged
                          ? 'bg-[#4D7C0F] dark:bg-[#84CC16] text-white shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none cursor-pointer'
                          : 'bg-[#D8DEE9] dark:bg-[#4C566A] text-[#4C566A] dark:text-[#D8DEE9] border-black/40 cursor-not-allowed opacity-60'
                      }`}
                    >
                      Save Changes
                    </button>
                  </div>
                </motion.div>
              );
            })()}
          </div>
        )}
      </AnimatePresence>
</>);
}
