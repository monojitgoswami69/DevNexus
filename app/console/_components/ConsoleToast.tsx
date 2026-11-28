import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import type { ConsoleModel } from '@/app/console/_hooks/useConsoleModel';

export function ConsoleToast({ toastMessage, setToastMessage }: Pick<ConsoleModel, 'toastMessage' | 'setToastMessage'>) {
  return (<>
      {/* ------------------- TOAST NOTIFICATION ------------------- */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.95 }}
            className="fixed top-16 right-2 sm:right-3 z-[9999] bg-[#00E676] text-black border-2 border-black py-2 px-3 shadow-none rounded-xl font-mono text-xs font-extrabold flex items-center gap-2 w-max max-w-[calc(100vw-1.5rem)]"
          >
            <button
              onClick={() => setToastMessage(null)}
              className="p-1 hover:bg-black/15 rounded-md transition-colors shrink-0 cursor-pointer text-black"
              title="Dismiss Notification"
            >
              <X className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
            <span className="shrink-0 leading-none">{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>
</>);
}
