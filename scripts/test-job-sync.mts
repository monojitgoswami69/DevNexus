import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { setTimeout as pause } from 'node:timers/promises';

const dir = mkdtempSync(join(tmpdir(), 'devgraph-job-sync-'));
process.env.DEVGRAPH_LOCAL = '1';
process.env.DEVGRAPH_LOCAL_DATA_DIR = dir;
process.env.DEVGRAPH_INTERNAL_SECRET = 'job-sync-test-secret';
const http = globalThis.fetch;
try {
  const { repo } = await import('../lib/repo');
  const { GET, POST } = await import('../app/api/analyze/route');
  const { GET: listIndexes } = await import('../app/api/indexes/route');
  const { POST: receiveCallback } = await import('../app/api/indexes/[id]/pipeline/route');
  const { getDemoGraphData } = await import('../lib/graphStore');
  const index = await repo.createIndexRow({ userId: 'local-user', repoName: 'fixture', repoUrl: '/fixture',
    visibility: 'Private', status: 'Queued', progress: 15, nodesCount: 'old graph', shareCode: 'ABCDEF' });
  const previous = getDemoGraphData();
  await repo.updateIndex(index.id, { graphData: previous });
  globalThis.fetch = async () => Response.json({ status: 'completed', job_id: 'fixture', index_id: index.id, nodes: [null], edges: [] });
  const response = await GET(new NextRequest(`http://fixture.test/api/analyze?job_id=fixture&index_id=${index.id}`));
  const saved = await repo.getIndexById(index.id);
  assert.deepEqual([response.status, saved?.status], [502, 'Failed']);
  assert.deepEqual(saved?.graphData, previous, 'a bad completion must not replace the last valid snapshot');
  const runs: string[] = [];
  const dispatcher: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.ok(typeof body.run_id === 'string');
    runs.push(body.run_id);
    return Response.json({ status: 'queued', job_id: `job-${runs.length}`, index_id: index.id, run_id: body.run_id }, { status: 202 });
  };
  async function start() {
    globalThis.fetch = dispatcher;
    const req = new NextRequest('http://fixture.test/api/analyze', {
      method: 'POST', body: JSON.stringify({ index_id: index.id, local_path: '/fixture' }),
    });
    const result = await POST(req);
    assert.equal(result.status, 202);
    assert.equal((await result.json()).run_id, undefined, 'the run token is private to the web and worker');
  }
  await start();
  await start();
  assert.notEqual(runs[0], runs[1]);
  assert.equal((await repo.getIndexSummary(index.id))?.analysisRunId, runs[1]);
  const activeRows = await (await listIndexes()).json();
  assert.equal(activeRows.find((row: { id: string }) => row.id === index.id)?.jobId, 'job-2');
  const callback = async (body: Record<string, unknown>, secret = 'job-sync-test-secret') => {
    return receiveCallback(new Request('http://fixture.test/pipeline', {
      method: 'POST', headers: { 'x-devgraph-internal-secret': secret },
      body: JSON.stringify(body),
    }), { params: Promise.resolve({ id: index.id }) });
  };

  assert.equal((await callback({ run_id: runs[1], status: 'completed', graph: previous }, 'bad-secret')).status, 401);
  assert.equal((await callback({ run_id: runs[0], status: 'completed', graph: previous })).status, 200);
  assert.equal((await repo.getIndexSummary(index.id))?.status, 'Queued');
  globalThis.fetch = async () => Response.json({
    status: 'completed', index_id: index.id, job_id: 'job-1', run_id: runs[0], ...previous,
  });
  assert.equal((await GET(new NextRequest(`http://fixture.test/api/analyze?job_id=job-1&index_id=${index.id}`))).status, 409);

  assert.equal((await callback({ run_id: runs[1], status: 'completed' })).status, 400);
  assert.equal((await callback({ run_id: runs[1], status: 'completed', graph: { nodes: [], edges: [] } })).status, 400);
  assert.equal((await callback({ run_id: runs[1], status: 'analyzing', progress: 75 })).status, 200);
  assert.equal((await repo.getIndexSummary(index.id))?.status, 'Queued', 'a progress poll cannot displace the static publish');
  assert.equal((await callback({ run_id: runs[1], status: 'graph_built', progress: 60, graph: previous })).status, 200);
  assert.equal((await repo.getIndexSummary(index.id))?.status, 'Analyzing');
  assert.equal((await callback({ run_id: runs[1], status: 'completed', graph: previous })).status, 200);
  assert.equal((await callback({ run_id: runs[1], status: 'graph_built', progress: 60, graph: previous })).status, 200);
  const finished = await repo.getIndexById(index.id);
  assert.equal(finished?.status, 'Ready');
  assert.equal(finished?.progress, 100);
  assert.equal(await repo.updateIndexForRun(index.id, runs[0]!, 2000, { status: 'Failed' }), false);

  await start();
  globalThis.fetch = async (url) => {
    assert.equal(new URL(String(url)).searchParams.get('snapshot'), 'static');
    return Response.json({
      job_id: 'job-3', index_id: index.id, run_id: runs[2],
      status: 'analyzing', snapshot_phase: 'static', ...previous,
    });
  };
  const recovery = await GET(new NextRequest(`http://fixture.test/api/analyze?job_id=job-3&index_id=${index.id}&view=status`));
  assert.equal(recovery.status, 200);
  const recoveryBody = await recovery.json();
  assert.equal(recoveryBody.graph_available, true);
  assert.equal(recoveryBody.snapshot_phase, undefined);
  assert.equal((await repo.getIndexSummary(index.id))?.status, 'Analyzing');
  assert.equal((await callback({ run_id: runs[2], status: 'cancelled', graph: previous })).status, 200);
  const cancelled = await repo.getIndexSummary(index.id);
  assert.equal(cancelled?.status, 'Failed');
  assert.equal(cancelled?.hasGraph, true);

} finally {
  globalThis.fetch = http;
  await pause(200); // let the isolated file store flush its debounce
  rmSync(dir, { force: true, recursive: true });
}
console.log('Index sync rejects invalid graphs and superseded updates, and preserves terminal snapshots.');
