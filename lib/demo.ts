import { initialGraphData } from './graphStore';

export const DEMO_REPO_NAME = 'DEMO GRAPH — Synthetic Sample (read-only; not your repository)';
export const DEMO_REPO_URL = '/explorer?demo=1';
export const demoCounts = () => `${initialGraphData.nodes.length} Nodes • ${initialGraphData.edges.length} Edges`;

export function demoIndexValues(userId: string) {
  return {
    id: `demo:${userId}`, userId,
    repoName: DEMO_REPO_NAME, repoUrl: DEMO_REPO_URL,
    visibility: 'Private', status: 'Ready', progress: 100,
    nodesCount: demoCounts(), shareCode: `DEMO-${userId}`,
  };
}
