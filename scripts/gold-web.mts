import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as pause } from 'node:timers/promises';
import { NextRequest } from 'next/server';
import { captureResponse, sortedGraph, writeSnapshot } from './gold-format.mts';
import { getDemoGraphData } from '../lib/graphStore';
import { LOCAL_PROVIDER_ID } from '../lib/mode';

const [output, mode, localPath] = process.argv.slice(2);
// Route-level test: supply only Next's ambient HTTP headers. Auth.js itself
// resolves the cookie-free request. Local mode uses its real file-backed repo.
const require = createRequire(import.meta.url);
require('next/headers').headers = async () => new Headers({ host: 'fixture.test' });
const http = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  assert.equal(url.origin, process.env.BACKEND_API_URL, 'web test may contact only the fixture daemon');
  return http(input, init);
};
const analyze = await import('../app/api/analyze/route');
const chat = await import('../app/api/chat/route');
const indexes = await import('../app/api/indexes/route');
const runtime = await import('../app/api/mode/route');
const contracts: Record<string, unknown> = {};
async function capture(name: string, result: Promise<Response>, status: number) {
  const { body, contract } = await captureResponse(await result, status);
  contracts[name] = contract;
  return body;
}
function request(path: string, body?: unknown) {
  return new NextRequest(`http://fixture.test/api/${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}
const local = mode === 'local';
assert.equal((await capture('mode', runtime.GET(), 200)).local, local);
await capture('chatInvalid', chat.POST(request('chat', {})), 400);
await capture('chatDemo', chat.POST(request('chat', { query: 'What does updatePreferences depend on?', mode: 'demo' })), 200);
await capture('analyzeInvalid', analyze.POST(request('analyze', {})), local ? 400 : 401);
await capture('indexes', indexes.GET(), local ? 200 : 401);
if (local) {
  const { handlers } = await import('../auth');
  const providers = await (await handlers.GET(new NextRequest('http://fixture.test/api/auth/providers'))).json();
  assert.equal(providers[LOCAL_PROVIDER_ID]?.type, 'credentials', 'local console must select a registered provider');
  writeSnapshot(output, 'demo', sortedGraph(getDemoGraphData()));
  const index = await capture('indexCreated', indexes.POST(request('indexes', { repoName: 'fixture', repoUrl: localPath })), 200);
  const job = await capture('analyzeAccepted', analyze.POST(request('analyze', { index_id: index.id, local_path: localPath })), 202);
  const path = `analyze?job_id=${encodeURIComponent(job.job_id)}&index_id=${encodeURIComponent(index.id)}`;
  const deadline = performance.now() + 8_000;
  let terminal;
  do {
    await pause(10);
    terminal = await capture('analyzeResult', analyze.GET(request(path)), 200);
  } while (terminal.status !== 'completed' && terminal.status !== 'failed' && performance.now() < deadline);
  assert.equal(terminal.status, 'completed');
  await capture('chatIndexed', chat.POST(request('chat', { mode: 'indexed', query: 'What calls listOrders?', graph: { nodes: terminal.nodes, edges: terminal.edges } })), 200);
} else {
  await capture('indexCreateDenied', indexes.POST(request('indexes', {})), 401);
  await capture('analyzePollDenied', analyze.GET(request('analyze?job_id=fixture')), 401);
  await capture('chatIndexedDenied', chat.POST(request('chat', { mode: 'indexed', query: 'What calls listOrders?', graph: {} })), 401);
}
writeSnapshot(output, `api-${mode}`, contracts);
