import { compactGraph } from '@/shared/compact-graph';
import { INTERNAL_SECRET_HEADER } from '@/shared/job-wire';
import { NextResponse } from 'next/server';
import { repo } from '@/lib/repo';
import { DEMO_REPO_NAME } from '@/lib/demo';
import { GraphValidationError, parseGraphData } from '@/lib/graphValidation';
import { mapPipelineStatus, pipelineRevision, pipelineStatusProgress } from '@/lib/pipelineStatus';
import { timingSafeEqual } from 'node:crypto';
import { readJsonObject } from '@/lib/jsonBody';
import { notifyIndexUpdate } from '@/app/api/analyze/index-events';

function internalSecretMatches(request: Request): boolean {
  const expected = process.env.DEVGRAPH_INTERNAL_SECRET;
  const received = request.headers.get(INTERNAL_SECRET_HEADER);
  if (!expected || !received) return false;
  const expectedBytes = Buffer.from(expected);
  const receivedBytes = Buffer.from(received);
  return expectedBytes.length === receivedBytes.length && timingSafeEqual(expectedBytes, receivedBytes);
}

/**
 * POST — Internal backend callback (`/api/indexes/<id>/pipeline`), secured by
 * the shared DEVGRAPH_INTERNAL_SECRET. This is the browser-independent
 * persistence path: the backend posts job status and (on graph_built /
 * completed) the validated graph snapshot, so a closed browser tab can never
 * leave an index stuck in an in-progress state.
 *
 * The callback never accepts a client-owned status mutation — generic PATCH
 * on the index only touches sharing settings.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!internalSecretMatches(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let runId: string | null = null;
  try {
    const { id } = await params;
    const body = await readJsonObject(request);
    if (!body) return NextResponse.json({ error: 'Expected a JSON object.' }, { status: 400 });
    if (body.errorMessage != null && typeof body.errorMessage !== 'string') {
      return NextResponse.json({ error: 'Invalid error message' }, { status: 400 });
    }
    const pipelineStatus = body.status;
    const mapped = mapPipelineStatus(pipelineStatus);
    if (!mapped || typeof pipelineStatus !== "string") return NextResponse.json({ error: 'Invalid pipeline status' }, { status: 400 });

    if (body.run_id !== undefined && typeof body.run_id !== "string") {
      return NextResponse.json({ error: "Invalid analysis run." }, { status: 400 });
    }
    runId = body.run_id ?? null;
    const existing = await repo.getIndexSummary(id);
    if (!existing) return NextResponse.json({ error: 'Index not found' }, { status: 404 });
    if (existing.repoName === DEMO_REPO_NAME) return NextResponse.json({ error: 'Demo index is read-only' }, { status: 409 });

    if ((existing.analysisRunId ?? null) !== runId) return NextResponse.json({ ok: true });
    const progress = pipelineStatusProgress(mapped, typeof body.progress === 'number' ? body.progress / 100 : undefined);
    const revision = pipelineRevision(pipelineStatus, progress);
    if ((existing.analysisRevision ?? 0) >= revision ||
        (runId && (pipelineStatus === 'analyzing' || pipelineStatus === 'enriching_commits') &&
          (existing.analysisRevision ?? 0) < pipelineRevision('graph_built', 0))) return NextResponse.json({ ok: true });
    if ((pipelineStatus === 'graph_built' || pipelineStatus === 'completed') && body.graph === undefined) {
      return NextResponse.json({ error: 'The worker did not send a graph snapshot.' }, { status: 400 });
    }
    const updateData: Record<string, unknown> = {
      status: mapped,
      progress,
      errorMessage: mapped === 'Failed' ? (body.errorMessage || 'Indexing failed') : null,
      updatedAt: new Date(),
    };

    if (typeof body.job_id === "string" && body.job_id.length <= 200) updateData.analysisJobId = body.job_id;
    if (typeof body.nodesCount === 'string' && body.nodesCount.length <= 200) updateData.nodesCount = body.nodesCount;
    if (body.graph !== undefined) {
      const graph = parseGraphData(body.graph);
      if (!graph.nodes.length) throw new GraphValidationError('Empty graph snapshot');
      updateData.graphData = compactGraph(graph);
    }
    if (mapped === 'Ready') updateData.lastIndexed = new Date();

    if (await repo.updateIndexForRun(id, runId, revision, updateData)) notifyIndexUpdate(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GraphValidationError) {
      return NextResponse.json({ error: 'Invalid graph payload' }, { status: 400 });
    }
    console.error('Pipeline callback error:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Failed to persist pipeline result' }, { status: 500 });
  }
}
