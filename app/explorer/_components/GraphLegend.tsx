import { ChevronDown } from 'lucide-react';
import { motion } from 'framer-motion';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';

export function GraphLegend({ theme, isChatOpen, chatWidth, isLegendOpen, setIsLegendOpen }: Pick<ExplorerModel, 'theme' | 'isChatOpen' | 'chatWidth' | 'isLegendOpen' | 'setIsLegendOpen'>) {
  return (<>
      {/* BOTTOM-RIGHT RELATIONSHIP LEGEND OVERLAY */}
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
        style={{ right: `${isChatOpen ? chatWidth + 24 : 24}px` }}
        className="absolute bottom-6 z-30 font-mono text-[11px] text-black dark:text-[#ECEFF4] origin-bottom-right transition-[right] duration-200 ease-out"
      >
        <div className="relative">
          {/* Hard Neobrutalist Shadow Layer */}
          <div className="absolute inset-0 bg-black translate-x-1 translate-y-1 rounded-lg -z-10" />

          {/* Main Legend Card Container */}
          <div
            className={`bg-[#E5E9F0] dark:bg-[#3B4252] border-3 border-black rounded-lg overflow-hidden transition-all duration-300 ease-in-out ${
              isLegendOpen
                ? 'w-72 max-h-[380px] p-3.5'
                : 'w-[115px] max-h-[38px] py-1.5 px-3'
            }`}
          >
          {/* Header (Full Upper Header Section Clickable to Expand / Collapse) */}
          <div
            onClick={() => setIsLegendOpen(!isLegendOpen)}
            className={`flex items-center justify-between gap-2.5 cursor-pointer select-none transition-all duration-300 ${
              isLegendOpen ? 'border-b border-black/15 dark:border-white/15 pb-2 mb-2.5' : ''
            }`}
            title={isLegendOpen ? "Collapse Legend" : "Expand Legend"}
          >
            <span className="font-extrabold uppercase text-black dark:text-[#ECEFF4] font-sans text-xs tracking-wider shrink-0">
              LEGEND
            </span>
            <div className="p-0.5 text-black dark:text-[#ECEFF4] hover:text-[#9B308F] transition-colors shrink-0">
              <ChevronDown className={`w-4 h-4 stroke-[2.5] transition-transform duration-300 ease-in-out ${isLegendOpen ? 'rotate-0' : 'rotate-180'}`} />
            </div>
          </div>

          {/* Content Wrapper */}
          <div className={`transition-opacity duration-200 overflow-y-auto ${isLegendOpen ? 'opacity-100 delay-100' : 'opacity-0 pointer-events-none'}`}>
            {/* 6 Visual Node Shapes */}
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 mb-2 font-bold border-b border-black/15 dark:border-white/15 pb-2.5 text-[11px]">

              {/* 1. Service (Hexagon) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <polygon points="0,-10 9,-5 9,5 0,10 -9,5 -9,-5" fill="#B48EAD" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Service</span>
              </div>

              {/* 2. Function (Rounded Rect) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <rect x="-10" y="-7" width="20" height="14" rx="3" fill="#88C0D0" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Function</span>
              </div>

              {/* 3. APIEndpoint (Diamond) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <polygon points="0,-10 10,0 0,10 -10,0" fill="#EBCB8B" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>APIEndpoint</span>
              </div>

              {/* 4. DBTable (Cylinder) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <path d="M -8,-5 L -8,5 A 8 3 0 0 0 8,5 L 8,-5 Z" fill="#A3BE8C" />
                  <path d="M -8,5 A 8 3 0 0 0 8,5" fill="none" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                  <line x1="-8" y1="-5" x2="-8" y2="5" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                  <line x1="8" y1="-5" x2="8" y2="5" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                  <ellipse cx="0" cy="-5" rx="8" ry="3" fill="#A3BE8C" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>DBTable</span>
              </div>

              {/* 5. Class (Rounded Square) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <rect x="-9" y="-9" width="18" height="18" rx="4" fill="#D087A0" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Class</span>
              </div>

              {/* 6. ExternalPackage (Octagon) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <polygon points="-3,-9 3,-9 9,-3 9,3 3,9 -3,9 -9,3 -9,-3" fill="#5E81AC" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>ExternalPackage</span>
              </div>

              {/* 7. Module (File) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <path d="M -9,-7 L 5,-7 L 9,-3 L 9,9 L -9,9 Z" fill="#81A1C1" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Module</span>
              </div>

              {/* 8. Type (Pentagon) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <polygon points="0,-11 11,-3 7,10 -7,10 -11,-3" fill="#8FBCBB" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Type</span>
              </div>

              {/* 9. Component (Trapezoid) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <polygon points="-7,-9 7,-9 11,9 -11,9" fill="#D08770" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Component</span>
              </div>

              {/* 10. Document (Page) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <rect x="-8" y="-10" width="16" height="20" rx="2" fill="#ECEFF4" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Document</span>
              </div>

              {/* 11. Decision (Banner) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <path d="M -9,-8 L 9,-8 L 9,4 L 0,10 L -9,4 Z" fill="#BF616A" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Decision</span>
              </div>

              {/* 12. Author (Person) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <circle cx="0" cy="-5" r="5" fill="#D087A0" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                  <path d="M -9,10 C -9,1 9,1 9,10 Z" fill="#D087A0" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Author</span>
              </div>

              {/* 13. Subsystem (Cluster) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <ellipse cx="0" cy="0" rx="11" ry="8" fill="#4C566A" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Subsystem</span>
              </div>

              {/* 14. Job (Chevron) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <path d="M -9,-7 L 1,-7 L 10,0 L 1,7 L -9,7 L -3,0 Z" fill="#EBCB8B" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Job</span>
              </div>

              {/* 15. Infra (Stack) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <rect x="-10" y="-9" width="20" height="18" rx="2" fill="#8FBCBB" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                  <line x1="-10" y1="-3" x2="10" y2="-3" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                  <line x1="-10" y1="3" x2="10" y2="3" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Infra</span>
              </div>

              {/* 16. Package (Cube) */}
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="-12 -12 24 24" className="shrink-0">
                  <path d="M -9,-3 L 0,-9 L 9,-3 L 9,6 L 0,11 L -9,6 Z" fill="#5E81AC" stroke={theme === 'dark' ? '#000000' : '#000000'} strokeWidth="1.5" />
                </svg>
                <span>Package</span>
              </div>

            </div>

            {/* Relationship Lines (Matching exact canvas edge casing & strokeDasharray) */}
            <div className="flex flex-col gap-1.5 font-bold text-[10px]">

              {/* CALLS */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#88C0D0" strokeWidth="3" strokeLinecap="round" />
                </svg>
                <span>CALLS (Call Flow)</span>
              </div>

              {/* HANDLES */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#EBCB8B" strokeWidth="3" strokeLinecap="round" />
                </svg>
                <span>HANDLES (API Linkage)</span>
              </div>

              {/* READ / WRITE */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#A3BE8C" strokeWidth="3" strokeLinecap="round" />
                </svg>
                <span>READ / WRITE (Database)</span>
              </div>

              {/* HAS_METHOD */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="2 4" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#D087A0" strokeWidth="3" strokeDasharray="2 4" strokeLinecap="round" />
                </svg>
                <span>HAS_METHOD (Class Member)</span>
              </div>

              {/* USES */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="5 5" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#5E81AC" strokeWidth="3" strokeDasharray="5 5" strokeLinecap="round" />
                </svg>
                <span>USES (External Dependency)</span>
              </div>

              {/* CONTAINS */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="1 3" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#4C566A" strokeWidth="3" strokeDasharray="1 3" strokeLinecap="round" />
                </svg>
                <span>CONTAINS (Structural)</span>
              </div>

              {/* IMPORTS */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="4 4" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#81A1C1" strokeWidth="3" strokeDasharray="4 4" strokeLinecap="round" />
                </svg>
                <span>IMPORTS (Module Graph)</span>
              </div>

              {/* RENDERS */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#D08770" strokeWidth="3" strokeLinecap="round" />
                </svg>
                <span>RENDERS (Composition)</span>
              </div>

              {/* EXTENDS */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="6 3" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#8FBCBB" strokeWidth="3" strokeDasharray="6 3" strokeLinecap="round" />
                </svg>
                <span>EXTENDS (Inheritance)</span>
              </div>

              {/* GOVERNS */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="2 4" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#BF616A" strokeWidth="3" strokeDasharray="2 4" strokeLinecap="round" />
                </svg>
                <span>GOVERNS (Decision)</span>
              </div>

              {/* AUTHORED */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="1 5" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#D087A0" strokeWidth="3" strokeDasharray="1 5" strokeLinecap="round" />
                </svg>
                <span>AUTHORED (Ownership)</span>
              </div>

              {/* PART_OF */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="1 4" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#4C566A" strokeWidth="3" strokeDasharray="1 4" strokeLinecap="round" />
                </svg>
                <span>PART_OF (Community)</span>
              </div>

              {/* RUNS */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeDasharray="7 4" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#EBCB8B" strokeWidth="3" strokeDasharray="7 4" strokeLinecap="round" />
                </svg>
                <span>RUNS (Entrypoint)</span>
              </div>

              {/* DEPLOYS / DEPENDS_ON */}
              <div className="flex items-center gap-2.5">
                <svg width="28" height="8" className="shrink-0">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#000000" strokeWidth="5" strokeLinecap="round" />
                  <line x1="0" y1="4" x2="28" y2="4" stroke="#8FBCBB" strokeWidth="3" strokeLinecap="round" />
                </svg>
                <span>DEPLOYS / DEPENDS_ON</span>
              </div>

            </div>
          </div>
        </div>
      </div>
    </motion.div>
</>);
}
