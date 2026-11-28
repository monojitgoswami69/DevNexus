import type { CompatibilityCoverage, EnrichmentCoverage } from "./graph-types";
import { parseCompatibilityCoverage, parseEnrichmentCoverage } from "./graph-validation";
import { isRecord } from "./wire";

export const WORKER_JOB_STATUSES = [
  "queued",
  "running",
  "graph_built",
  "analyzing",
  "completed",
  "failed",
  "cancelled",
] as const;

export type WorkerJobStatus = (typeof WORKER_JOB_STATUSES)[number];

export const INTERNAL_SECRET_HEADER = "x-devgraph-internal-secret";
export const SNAPSHOT_STATIC_PARAM = "static";

export type DbIndexStatus = "Queued" | "Parsing" | "Analyzing" | "Ready" | "Failed";

export function mapPipelineStatus(status: unknown): DbIndexStatus | null {
  switch (status) {
    case "queued": return "Queued";
    case "running": return "Parsing";
    case "graph_built":
    case "enriching_commits":
    case "analyzing": return "Analyzing";
    case "completed": return "Ready";
    case "cancelled":
    case "failed": return "Failed";
    default: return null;
  }
}

export function pipelineStatusProgress(status: DbIndexStatus, reported?: number): number {
  if (status === "Ready") return 100;
  if (status === "Failed") return 0;
  const fraction = Number(reported ?? 0);
  if (!Number.isFinite(fraction)) return 35;
  return Math.max(15, Math.min(95, Math.round(fraction * 100)));
}

/** Flows forward within a single run, even when callbacks and polls finish out of order. */
export function pipelineRevision(status: string, progress: number): number {
  if (status === "queued") return 1;
  if (status === "running") return 200 + progress;
  if (status === "graph_built") return 400;
  if (status === "enriching_commits") return 500 + progress;
  if (status === "analyzing") return 600 + progress;
  return 1000;
}

export interface JobPayload {
  job_id: string;
  status: string;
  index_id?: string;
  run_id?: string;
  snapshot_phase?: "static";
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

const optionalNumber = (v: unknown) => v === undefined || (typeof v === "number" && Number.isFinite(v));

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
  return isRecord(v) && typeof v.job_id === "string" && v.job_id.length > 0 && typeof v.status === "string" && mapPipelineStatus(v.status) !== null &&
    (v.graph_available === undefined || typeof v.graph_available === "boolean") &&
    (v.snapshot_phase === undefined || (v.snapshot_phase === SNAPSHOT_STATIC_PARAM && v.status === "analyzing")) &&
    (v.run_id === undefined || typeof v.run_id === "string") &&
    (v.index_id === undefined || typeof v.index_id === "string") && (v.error == null || typeof v.error === "string") &&
    (v.progress === undefined || (isRecord(v.progress) && optionalNumber(v.progress.fraction) &&
      optionalNumber(v.progress.completed_stages) && optionalNumber(v.progress.total_stages))) &&
    (v.summary === undefined || (isRecord(v.summary) && optionalNumber(v.summary.total_components) && optionalNumber(v.summary.functions))) &&
    optionalNumber(v.commitsProcessed) && optionalNumber(v.nodesAnalyzed) && validJobCoverage(v) &&
    (v.nodes === undefined || Array.isArray(v.nodes)) && (v.edges === undefined || Array.isArray(v.edges));
}
