'use client';

import { Suspense } from 'react';
import { useExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';
import { ExplorerToolbar } from '@/app/explorer/_components/ExplorerToolbar';
import { RepositoryOutline } from './_components/RepositoryOutline';
import { GraphCanvas } from '@/app/explorer/_components/GraphCanvas';
import { NodeInspector } from '@/app/explorer/_components/NodeInspector';
import { ZoomControls } from '@/app/explorer/_components/ZoomControls';
import { GraphLegend } from '@/app/explorer/_components/GraphLegend';
import { ExplorerChat } from '@/app/explorer/_components/ExplorerChat';
import { ChangelogComparison } from '@/app/explorer/_components/ChangelogComparison';


function ExplorerContent() {
  const model = useExplorerModel();
  const { containerRef } = model;
  return (
    <div
      ref={containerRef}
      className="w-screen h-screen overflow-hidden bg-[#ECEFF4] dark:bg-[#2E3440] relative select-none text-[#2E3440] dark:text-[#ECEFF4] transition-colors duration-150"
    >
      <ExplorerToolbar {...model} />
      <RepositoryOutline {...model} />
      {model.loading && <p role="status" className="absolute z-30 top-24 left-6 text-sm">Loading repository graph…</p>}
      {model.activeBlastRadius && (
        <button
          type="button"
          onClick={() => model.setActiveBlastRadius(null)}
          className="absolute top-20 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-xl border-2 border-black bg-[#BF616A] text-white text-xs font-mono font-bold shadow-neo-sm cursor-pointer hover:opacity-90"
        >
          Blast Radius: {model.activeBlastRadius.target_name} ({model.activeBlastRadius.total_impacted} impacted · {model.activeBlastRadius.severity}) · Clear
        </button>
      )}
      <GraphCanvas {...model} />
      <NodeInspector {...model} />
      <ZoomControls {...model} />
      <GraphLegend {...model} />
      <ExplorerChat {...model} />
      <ChangelogComparison {...model} />
    </div>
  );
}

export default function SinglePageFullGraph() {
  return (
    <Suspense fallback={<p role="status" className="absolute z-30 top-24 left-6 text-sm">Loading repository graph…</p>}>
      <ExplorerContent />
    </Suspense>
  );
}
