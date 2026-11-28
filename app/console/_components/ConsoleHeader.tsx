import Link from 'next/link';
import { CoolThemeToggle } from '@/components/ui/cool-theme-toggle';

export function ConsoleHeader() {
  return (<>
      {/* ------------------- STICKY HEADER ------------------- */}
      <header className="w-full shrink-0 z-40 bg-[#ECEFF4]/90 dark:bg-[#2E3440]/90 backdrop-blur-md border-b-3 border-black px-4 sm:px-5 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/" className="flex items-center gap-2 group" title="Return to DevAtlas Home">
            <img src="/devgraph.png" alt="DevAtlas Logo" className="w-8 h-8 object-contain group-hover:scale-105 transition-transform" />
            <span className="font-black text-lg tracking-tight uppercase hover:text-[#7C3AED] dark:hover:text-[#00E5FF] transition-colors">
              DEVATLAS
            </span>
          </Link>
          <span className="text-black/40 dark:text-white/40 text-sm font-normal">•</span>
          <span className="font-black text-lg tracking-tight uppercase select-none">
            CONSOLE
          </span>
        </div>

        <div className="flex items-center gap-3 sm:gap-4">
          <CoolThemeToggle size="md" />
        </div>
      </header>
</>);
}
