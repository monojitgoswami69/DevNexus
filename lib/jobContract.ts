import { mapPipelineStatus } from './pipelineStatus';
import type { CompatibilityCoverage, EnrichmentCoverage } from './graph/types';
import { parseCompatibilityCoverage, parseEnrichmentCoverage } from './graphValidation';
import { isRecord } from './wire';

export interface JobPayload {
  job_id: string;
  status: string;
  index_id?: string;
  run_id?: string;
  snapshot_phase?: 'static';
  graph_available?: boolean;
  progress?: { fraction?: number; completed_stages?: number; total_stages?: number };
  summary?: { total_components?: number; functions?: number };
  compatibility?: CompatibilityCoverage;
  enrichment?: EnrichmentCoverage;
  commitsProcessed?: number;
  nodesAnalyzed?: number;
  nodes?: unknown[];
  edges?: unknown[];
  error?: string | null;
}

const optionalNumber = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v));

function validJobCoverage(payload: Record<string, unknown>): boolean {
  try {
    if (payload.enrichment !== undefined) parseEnrichmentCoverage(payload.enrichment);
    if (payload.compatibility !== undefined) parseCompatibilityCoverage(payload.compatibility);
    return true;
  } catch {
    return false;
  }
}

/** The graph itself is validated by parseGraphData at snapshot consumption. */
export function isJobPayload(v: unknown): v is JobPayload {
  return isRecord(v) && typeof v.job_id === 'string' && v.job_id.length > 0 && typeof v.status === 'string' && mapPipelineStatus(v.status) !== null &&
    (v.graph_available === undefined || typeof v.graph_available === "boolean") &&
    (v.snapshot_phase === undefined || (v.snapshot_phase === 'static' && v.status === 'analyzing')) &&
    (v.run_id === undefined || typeof v.run_id === 'string') &&
    (v.index_id === undefined || typeof v.index_id === 'string') && (v.error == null || typeof v.error === 'string') &&
    (v.progress === undefined || (isRecord(v.progress) && optionalNumber(v.progress.fraction) &&
      optionalNumber(v.progress.completed_stages) && optionalNumber(v.progress.total_stages))) &&
    (v.summary === undefined || (isRecord(v.summary) && optionalNumber(v.summary.total_components) && optionalNumber(v.summary.functions))) &&
    optionalNumber(v.commitsProcessed) && optionalNumber(v.nodesAnalyzed) && validJobCoverage(v) &&
    (v.nodes === undefined || Array.isArray(v.nodes)) && (v.edges === undefined || Array.isArray(v.edges));
}
