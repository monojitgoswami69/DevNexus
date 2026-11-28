import { ZoomIn, ZoomOut } from 'lucide-react';
import { motion } from 'framer-motion';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';

export function ZoomControls({ zoomScale, calculateInitialCenter, handleZoomStep }: Pick<ExplorerModel, 'zoomScale' | 'calculateInitialCenter' | 'handleZoomStep'>) {
  return (<>
      {/* BOTTOM-LEFT VERTICAL ZOOM CONTROLS OVERLAY */}
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
        className="absolute bottom-6 left-6 z-30 bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black py-2 px-1.5 w-[58px] min-w-[58px] shadow-neo-sm flex flex-col items-center gap-1.5 font-mono text-[#2E3440] dark:text-[#ECEFF4] rounded-2xl"
      >
        {/* Zoom In (Top) */}
        <button
          onClick={() => handleZoomStep(0.15)}
          className="p-1 hover:text-[#9B308F] transition-colors cursor-pointer shrink-0"
          title="Zoom In"
        >
          <ZoomIn className="w-4 h-4 stroke-[2.5]" />
        </button>

        {/* Divider */}
        <div className="w-full border-b border-black/15 dark:border-white/15" />

        {/* Percentage Value (Middle - Click to Reset to 100% Centered) */}
        <button
          onClick={() => calculateInitialCenter(1.0)}
          className="w-full text-center py-0.5 font-mono font-extrabold text-[11px] tracking-tight hover:text-[#9B308F] transition-colors cursor-pointer select-none shrink-0 rounded-lg"
          title="Click to reset zoom & re-center"
        >
          {Math.round(zoomScale * 100)}%
        </button>

        {/* Divider */}
        <div className="w-full border-b border-black/15 dark:border-white/15" />

        {/* Zoom Out (Bottom) */}
        <button
          onClick={() => handleZoomStep(-0.15)}
          className="p-1 hover:text-[#9B308F] transition-colors cursor-pointer shrink-0"
          title="Zoom Out"
        >
          <ZoomOut className="w-4 h-4 stroke-[2.5]" />
        </button>
      </motion.div>
</>);
}
