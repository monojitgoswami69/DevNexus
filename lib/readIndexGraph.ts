import { repo } from './repo';
import { DEMO_REPO_NAME } from './demo';
import { getDemoGraphData } from './graphStore';
import { GraphValidationError, parseGraphData } from './graphValidation';

export class IndexGraphError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function readIndexGraph(userId: string, indexId: string) {
  const index = await repo.getIndexById(indexId);
  if (!index || (index.userId !== userId && !(await repo.hasSharedAccess(userId, indexId)))) {
    throw new IndexGraphError('Index not found', 404);
  }
  if (index.repoName === DEMO_REPO_NAME) return getDemoGraphData();
  if (!index.graphData) throw new IndexGraphError('Graph is not available yet', 409);
  try {
    return parseGraphData(index.graphData);
  } catch (error) {
    if (error instanceof GraphValidationError) throw new IndexGraphError('Persisted graph failed validation', 500);
    throw error;
  }
}
