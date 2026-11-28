import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, FileCode, Folder, Map as MapIcon } from 'lucide-react';
import { getDemoGraphData, type GraphNode } from '@/lib/graphStore';
import type { ExplorerModel } from '../_hooks/useExplorerModel';
import { GraphListPage } from './GraphListPage';

interface Directory {
  folders: Map<string, Directory>;
  files: Map<string, GraphNode[]>;
}

function directory(): Directory {
  return { folders: new Map(), files: new Map() };
}

function buildOutline(nodes: GraphNode[]) {
  const root = directory();
  const repositoryNodes: GraphNode[] = [];
  for (const node of nodes) {
    if (!node.file_path) {
      repositoryNodes.push(node);
      continue;
    }
    const parts = node.file_path.split(/[\\/]/).filter(Boolean);
    const filename = parts.pop();
    if (!filename) {
      repositoryNodes.push(node);
      continue;
    }
    let parent = root;
    for (const part of parts) {
      if (!parent.folders.has(part)) parent.folders.set(part, directory());
      parent = parent.folders.get(part)!;
    }
    if (!parent.files.has(filename)) parent.files.set(filename, []);
    parent.files.get(filename)!.push(node);
  }
  return { root, repositoryNodes };
}

function NodeList({ nodes, select }: { nodes: GraphNode[]; select: (n: GraphNode) => void }) {
  return <GraphListPage items={nodes}>{page => <ul>{page.map(node => <li key={node.id}>
    <button type="button" className="w-full px-2 py-1 text-left hover:underline break-words" onClick={() => select(node)}>
      {node.name} <span className="opacity-65 text-[10px]">{node.type}</span>
    </button>
  </li>)}</ul>}</GraphListPage>;
}

function OutlineBranch({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer py-1 break-words">{title}</summary>
    {expanded && <div className="ml-3 border-l border-current/25 pl-2">{children}</div>}
  </details>;
}

function FolderContents({ folder, select }: { folder: Directory; select: (node: GraphNode) => void }) {
  const entries = useMemo(() => [
    ...[...folder.folders.keys()].sort().map(name => ({ name, directory: true })),
    ...[...folder.files.keys()].sort().map(name => ({ name, directory: false })),
  ], [folder]);
  return <GraphListPage items={entries}>{page => page.map(({ name, directory }) => directory
    ? <OutlineBranch key={'d/' + name} title={<><Folder className="mr-1 inline h-4 w-4" />{name}</>}>
      <FolderContents folder={folder.folders.get(name)!} select={select} />
    </OutlineBranch>
    : <OutlineBranch key={'f/' + name} title={<><FileCode className="mr-1 inline h-4 w-4" />{name}</>}>
      <NodeList nodes={folder.files.get(name)!} select={select} />
    </OutlineBranch>
  )}</GraphListPage>;
}

export function RepositoryOutline({ snapshot, hideGraph, centerOnNode }: Pick<ExplorerModel, 'snapshot' | 'hideGraph' | 'centerOnNode'>) {
  const [open, setOpen] = useState(false);
  const outline = useMemo(() => open ? buildOutline(snapshot?.nodes ?? getDemoGraphData().nodes) : null, [open, snapshot]);
  if (hideGraph) return null;
  const coverage = snapshot?.enrichment;
  const select = (node: GraphNode) => { centerOnNode(node); setOpen(false); };
  return <aside className="absolute top-[4.8rem] left-6 z-30 max-w-[min(22rem,80vw)] text-xs">
    <button aria-expanded={open} onClick={() => setOpen(v => !v)} className="flex items-center gap-2 rounded-xl border-2 border-black bg-[#ECEFF4] dark:bg-[#3B4252] px-3 py-2 font-bold shadow-neo-sm">
      <MapIcon size={16} /> Repository outline <ChevronDown size={14} />
    </button>
    {open && outline && <div className="mt-2 max-h-[60vh] overflow-auto rounded-xl border-2 border-black bg-[#ECEFF4] dark:bg-[#3B4252] p-3 shadow-neo-sm">
      {coverage && <div className="mb-2 border-b pb-2" role="status">
        <strong>AI analysis · {coverage.analyzed}/{coverage.total} nodes</strong>
        {coverage.reason && <p className="mt-1">{coverage.reason}</p>}
      </div>}
      {snapshot?.compatibility && <p className="mb-2">{snapshot.compatibility.supported_files} of {snapshot.compatibility.source_files} source files use supported languages.</p>}
      {!!snapshot?.truncations?.length && <ul className="mb-2 space-y-1">{snapshot.truncations.map((item, index) => <li key={index}>{item.detail}</li>)}</ul>}
      <FolderContents folder={outline.root} select={select} />
      {!!outline.repositoryNodes.length && <OutlineBranch title="Repository-wide nodes">
        <NodeList nodes={outline.repositoryNodes} select={select} />
      </OutlineBranch>}
    </div>}
  </aside>;
}
