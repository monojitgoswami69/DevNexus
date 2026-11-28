import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, AlertTriangle, X, Plus } from 'lucide-react';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';

export function JoinIndexDialog({ showAccessCodeModal, setShowAccessCodeModal, inputAccessCode, setInputAccessCode, accessCodeError, setAccessCodeError, isCheckingAccessCode, handleJoinWithAccessCode }: Pick<ConsoleModel, 'showAccessCodeModal' | 'setShowAccessCodeModal' | 'inputAccessCode' | 'setInputAccessCode' | 'accessCodeError' | 'setAccessCodeError' | 'isCheckingAccessCode' | 'handleJoinWithAccessCode'>) {
  return (<>
      {/* ================= SECTION 8: ENTER ACCESS CODE MODAL ================= */}
      <AnimatePresence>
        {showAccessCodeModal && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowAccessCodeModal(false);
                setAccessCodeError('');
                setInputAccessCode('');
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm cursor-default"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="bg-[#ECEFF4] dark:bg-[#2E3440] border-3 border-black p-6 sm:p-8 shadow-neo-lg rounded-3xl max-w-md w-full space-y-5 relative font-mono text-left"
            >
              {/* Top Header Row with Title and Close Button */}
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white">
                  Enter Shared Access Code
                </h3>
                <button
                  onClick={() => {
                    setShowAccessCodeModal(false);
                    setAccessCodeError('');
                    setInputAccessCode('');
                  }}
                  className="w-8 h-8 bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black flex items-center justify-center rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>

              <p className="text-xs text-[#4C566A] dark:text-[#D8DEE9] font-bold leading-relaxed">
                Enter an access code shared by your team to add their private codebase graph to your indexes.
              </p>

              <div className="space-y-4">
                <input
                  type="text"
                  value={inputAccessCode}
                  onChange={(e) => {
                    setInputAccessCode(e.target.value.toUpperCase().slice(0, 6));
                    setAccessCodeError('');
                  }}
                  placeholder="e.g. PBGUCS"
                  maxLength={6}
                  className="w-full bg-white dark:bg-[#3B4252] text-[#7C3AED] dark:text-[#FFE600] border-2 border-black p-3 px-4 text-center text-xl tracking-widest font-black uppercase rounded-2xl outline-none focus:outline-none focus:ring-0 shadow-neo-sm placeholder:text-black/30 dark:placeholder:text-white/30"
                />

                {accessCodeError && (
                  <p className="text-xs font-bold text-[#BF616A] flex items-center justify-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{accessCodeError}</span>
                  </p>
                )}

                <div className="flex items-center justify-end pt-2">
                  <button
                    type="button"
                    disabled={isCheckingAccessCode}
                    onClick={handleJoinWithAccessCode}
                    className="bg-[#4D7C0F] dark:bg-[#84CC16] text-white border-2 border-black px-6 py-2.5 text-xs font-black uppercase shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {isCheckingAccessCode ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>Checking DB...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                        <span>Add Index</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
</>);
}
