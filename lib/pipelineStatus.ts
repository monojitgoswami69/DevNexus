export {
  type DbIndexStatus,
  mapPipelineStatus,
  pipelineStatusProgress,
  pipelineRevision,
} from '../shared/job-wire';

export const INDEX_GRAPH_STATUS_HEADER = 'x-devatlas-index-status';

export function isIndexingStatus(status: string | null): boolean {
  return status === 'Queued' || status === 'Parsing' || status === 'Analyzing';
}
