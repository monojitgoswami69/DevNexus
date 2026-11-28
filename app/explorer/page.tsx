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
  const { containerRef, handleMouseDown, handleMouseMove, handleMouseUp } = model;
  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      className="w-screen h-screen overflow-hidden bg-[#ECEFF4] dark:bg-[#2E3440] relative select-none text-[#2E3440] dark:text-[#ECEFF4] transition-colors duration-150"
    >
      <ExplorerToolbar {...model} />
      <RepositoryOutline {...model} />
      {model.loading && <p role="status" className="absolute z-30 top-24 left-6 text-sm">Loading repository graph…</p>}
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
