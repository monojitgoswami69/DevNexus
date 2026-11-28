/**
 * Shared mapping from backend pipeline JobStatus to the frontend's DB status
 * enum. Two consumers need it: the authenticated analysis proxy (which syncs
 * job state into the `indexes` table) and the signed backend callback
 * (`/api/indexes/[id]/pipeline`). Keeping one implementation means the two
 * paths can never disagree about what a backend status means.
 */

export type DbIndexStatus = 'Queued' | 'Parsing' | 'Analyzing' | 'Ready' | 'Failed';

export function mapPipelineStatus(status: unknown): DbIndexStatus | null {
  switch (status) {
    case 'queued': return 'Queued';
    case 'running': return 'Parsing';
    case 'graph_built':
    case 'enriching_commits':
    case 'analyzing': return 'Analyzing';
    case 'completed': return 'Ready';
    case 'cancelled':
    case 'failed': return 'Failed';
    default: return null;
  }
}

export function pipelineStatusProgress(status: DbIndexStatus, reported?: number): number {
  if (status === 'Ready') return 100;
  if (status === 'Failed') return 0;
  const fraction = Number(reported ?? 0);
  if (!Number.isFinite(fraction)) return 35;
  return Math.max(15, Math.min(95, Math.round(fraction * 100)));
}

/** Flows forward within a single run, even when callbacks and polls finish out of order. */
export function pipelineRevision(status: string, progress: number): number {
  if (status === 'queued') return 1;
  if (status === 'running') return 200 + progress;
  if (status === 'graph_built') return 400;
  if (status === 'enriching_commits') return 500 + progress;
  if (status === 'analyzing') return 600 + progress;
  return 1000;
}
