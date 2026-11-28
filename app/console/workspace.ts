import { deriveGraphEdges } from '@/lib/graphStore';
import type { GraphEdge, GraphNode } from '@/lib/graphStore';
import { DEMO_REPO_NAME, DEMO_REPO_URL, demoCounts } from '@/lib/demo';
import type { RepoItem } from '@/app/console/types';

/** Maps backend JobStatus to the RepoItem.status enum + display label. */
export function mapStatus(jobStatus: string): { status: RepoItem['status']; label: string } {
  switch (jobStatus) {
    case 'running':         return { status: 'Parsing',    label: 'Building graph' };
    case 'graph_built':     return { status: 'Analyzing',  label: 'Graph ready' };
    case 'enriching_commits': return { status: 'Analyzing', label: 'Fetching Commits' };
    case 'analyzing':       return { status: 'Analyzing',  label: 'AI enrichment' };
    case 'completed':       return { status: 'Ready',      label: 'Ready' };
    case 'cancelled':       return { status: 'Failed',     label: 'Cancelled' };
    case 'failed':          return { status: 'Failed',     label: 'Failed' };
    default:                return { status: 'Queued',     label: 'Queued' };
  }
}
export function persistPipelineGraph(nodes: GraphNode[], suppliedEdges?: GraphEdge[]): boolean {
  const edges = suppliedEdges?.length ? suppliedEdges : deriveGraphEdges(nodes);
  const graph = { nodes, edges };

  try {
    sessionStorage.setItem('devgraph_pipeline_graph', JSON.stringify(graph));
    sessionStorage.removeItem('devgraph_pipeline_nodes');
    return true;
  } catch {
    // Fall through to a smaller payload without model-generated text/history.
  }

  try {
    const liteNodes = nodes.map((node) => ({
      ...node,
      ai_analysis: '',
      commit_history: [],
    } as GraphNode));
    const liteGraph = { nodes: liteNodes, edges: deriveGraphEdges(liteNodes) };
    sessionStorage.setItem('devgraph_pipeline_graph', JSON.stringify(liteGraph));
    sessionStorage.removeItem('devgraph_pipeline_nodes');
    return true;
  } catch {
    try {
      sessionStorage.removeItem('devgraph_pipeline_graph');
      sessionStorage.removeItem('devgraph_pipeline_nodes');
    } catch { /* storage is unavailable */ }
    console.warn('Graph could not be cached in sessionStorage; use the persisted index graph from the console.');
    return false;
  }
}
// Helper to generate 6-char code excluding ambiguous chars (0, O, 1, I, l)
export function generateShareCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}
// Pure frontend-only permanent demo repo item (constant across renders —
// hoisted to module scope so callbacks depending on it stay referentially
// stable and exhaustive-deps stays satisfied without re-creating it).
export const demoRepo: RepoItem = {
  id: 'permanent-demo-repo',
  name: DEMO_REPO_NAME,
  url: DEMO_REPO_URL,
  lastIndexed: 'Always available',
  nodesCount: demoCounts(),
  visibility: 'Public',
  status: 'Ready',
  progress: 100,
  isDemoRepo: true,
  shareCode: 'DG226X',
  isOwner: true,
};
