import { NextResponse } from "next/server";
import { repo } from "@/lib/repo";
import { GraphValidationError, parseGraphData } from "@/lib/graphValidation";
import { mapPipelineStatus, pipelineRevision, pipelineStatusProgress } from "@/lib/pipelineStatus";
import { isJobPayload, type JobPayload } from "@/lib/jobContract";
import { errorText } from "@/lib/wire";
import { compactGraph } from "@/shared/compact-graph";
import { SNAPSHOT_STATIC_PARAM } from "@/shared/job-wire";

export const BACKEND_URL = process.env.BACKEND_API_URL || "http://localhost:3001";

export async function getJobStatus({ jobId, indexId, userId, statusOnly, signal }: {
  jobId: string;
  indexId: string | null;
  userId: string;
  statusOnly: boolean;
  signal: AbortSignal;
}) {
  try {
    // Ownership pre-check: a poll bound to an index must belong to the caller.
    // (The backend response also carries index_id, verified again below.)
    const requestedIndex = indexId ? await repo.getIndexSummary(indexId) : null;
    if (indexId && requestedIndex?.userId !== userId) {
      return NextResponse.json({ error: "Index not found." }, { status: 404 });
    }
    if (requestedIndex?.analysisJobId && requestedIndex.analysisJobId !== jobId) {
      return NextResponse.json({ error: "This analysis run has been superseded." }, { status: 409 });
    }

    // Proxy to backend — forward errors, don't mask them
    try {
      const query = new URLSearchParams({ job_id: jobId });
      if (indexId) query.set("index_id", indexId);
      if (requestedIndex?.analysisRunId && (requestedIndex.analysisRevision ?? 0) < pipelineRevision('graph_built', 0)) {
        query.set("snapshot", SNAPSHOT_STATIC_PARAM);
      }
      const headers: Record<string, string> = {};
      if (process.env.BACKEND_API_TOKEN) headers.Authorization = `Bearer ${process.env.BACKEND_API_TOKEN}`;
      const res = await fetch(`${BACKEND_URL}/api/analyze?${query}`, {
        headers,
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });

      if (res.ok) {
        const data: unknown = await res.json();
        if (!isJobPayload(data) || data.job_id !== jobId) return NextResponse.json({ error: 'Invalid analysis job response.' }, { status: 502 });
        // A job ID is not an access grant. Authorize the backend's actual
        // binding even when the caller omitted the optional index hint.
        const boundId = data?.index_id;
        const boundIndex = typeof boundId === "string" && boundId
          ? requestedIndex ?? await repo.getIndexSummary(boundId)
          : null;
        if (!boundIndex || boundIndex.id !== boundId || boundIndex.userId !== userId) {
          return NextResponse.json({ error: "Analysis job not found." }, { status: 404 });
        }
        if ((boundIndex.analysisRunId ?? null) !== (data.run_id ?? null)) {
          return NextResponse.json({ error: "This analysis run has been superseded." }, { status: 409 });
        }
        return await respondToJob(boundIndex.id, data, res.status, userId, statusOnly ? boundIndex.hasGraph : undefined);
      }

      // Backend returned an error — forward it
      const message = errorText(await res.json().catch(() => null), `Backend error (${res.status})`);
      return NextResponse.json({ error: message }, { status: res.status });
    } catch {
      return NextResponse.json(
        { error: "Analysis backend is not running." },
        { status: 503 },
      );
    }
  } catch (error) {
    console.error("Analysis poll error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to poll job status." }, { status: 500 });
  }
}

export async function respondToJob(
  indexId: string,
  job: JobPayload,
  httpStatus: number,
  userId: string,
  knownGraphAvailability?: boolean,
) {
  let graphData: ReturnType<typeof parseGraphData> | undefined;
  if (job.snapshot_phase === 'static' || job.status === 'graph_built' || job.status === 'completed' ||
      (job.status === 'cancelled' && (job.nodes !== undefined || job.edges !== undefined))) {
    try {
      if (!Array.isArray(job.nodes) || job.nodes.length === 0 || !Array.isArray(job.edges)) throw new GraphValidationError('Missing snapshot');
      graphData = parseGraphData(job);
    } catch (error) {
      if (!(error instanceof GraphValidationError)) throw error;
      const message = 'Latest graph snapshot failed validation; the previous snapshot was kept.';
      await syncIndexFromJob(indexId, { ...job, status: 'failed', error: message }, undefined, userId);
      return NextResponse.json({ error: message }, { status: 502 });
    }
  }
  try {
    const snapshotJob = job.snapshot_phase === 'static'
      ? { ...job, status: 'graph_built', progress: { fraction: 0.6 } }
      : job;
    await syncIndexFromJob(indexId, snapshotJob, graphData, userId);
  } catch (error) {
    console.error("Index status sync error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to save the analysis state." }, { status: 503 });
  }
  const { run_id: _runId, snapshot_phase: _snapshotPhase, ...publicJob } = job;
  if (knownGraphAvailability !== undefined) {
    const { nodes: _nodes, edges: _edges, ...status } = publicJob;
    return NextResponse.json({ ...status, graph_available: knownGraphAvailability || graphData !== undefined }, { status: httpStatus });
  }
  return NextResponse.json(publicJob, { status: httpStatus });
}

async function syncIndexFromJob(
  indexId: string,
  job: JobPayload,
  graphData: ReturnType<typeof parseGraphData> | undefined,
  userId: string,
): Promise<void> {
  if (job.index_id && job.index_id !== indexId) return;
  const status = mapPipelineStatus(job.status);
  if (!status) return;

  const current = await repo.getIndexSummary(indexId);
  if (!current || current.userId !== userId || current.repoName.startsWith("DEMO GRAPH")) return;

  const runId = job.run_id ?? null;
  if ((current.analysisRunId ?? null) !== runId) return;
  // Preserve the static snapshot transition if an enrichment-status poll beats its callback.
  if (runId && (job.status === 'analyzing' || job.status === 'enriching_commits') &&
      (current.analysisRevision ?? 0) < pipelineRevision('graph_built', 0)) return;
  const progress = pipelineStatusProgress(status, job.progress?.fraction);
  const revision = pipelineRevision(job.status, progress);
  const nodesCount = typeof job.summary?.total_components === "number"
    ? `${job.summary.total_components} Nodes • ${job.summary.functions ?? 0} Functions`
    : undefined;
  const errorMessage = status === 'Failed' ? (job.error || 'Indexing failed') : null;

  // Skip the write entirely when nothing the row stores has changed — the
  // 2s poll used to issue an UPDATE every tick even while idle.
  const unchanged =
    current.status === status &&
    current.progress === progress &&
    (nodesCount === undefined || current.nodesCount === nodesCount) &&
    (current.errorMessage ?? null) === errorMessage &&
    graphData === undefined;
  if (unchanged) return;

  const updateData: Record<string, unknown> = {
    status,
    progress,
    errorMessage,
    updatedAt: new Date(),
  };
  if (nodesCount !== undefined) updateData.nodesCount = nodesCount;
  if (graphData !== undefined) updateData.graphData = compactGraph(graphData);
  if (status === 'Ready') updateData.lastIndexed = new Date();
  await repo.updateIndexForRun(indexId, runId, revision, updateData);
}
