import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { captureResponse, compare, sortedGraph, writeSnapshot } from '../../scripts/gold-format.mts';
import { buildApp } from '../src/app';
import { createJob, runPipeline } from '../src/lib/pipeline/orchestrator';
import { runStage1 } from '../src/lib/pipeline/stage1-ast';
import { runStage2 } from '../src/lib/pipeline/stage2-classify';
import { runStage3 } from '../src/lib/pipeline/stage3-verify';
import type { WorkingNode } from '../src/lib/pipeline/types';
import { collectLocalSources } from './collect-local.mts';

const [scratch, output, onlyFixture] = process.argv.slice(2);
const fixtures = fileURLToPath(new URL('../fixtures/', import.meta.url));
const root = resolve(fixtures, '../..');
const fixtureNames = readdirSync(fixtures, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== '__gold__').map(e => e.name).sort(compare);
const source = join(scratch, 'input');
mkdirSync(source);
process.chdir(source);

// Only the external wire responses are fixtures. The SDK, key acquisition, commit
// enrichment, prompt construction, graph mutation and job lifecycle all run normally.
const http = globalThis.fetch;
const filesForHistory = new Map<string, string>();
const unexpected: string[] = [];
let historyGate: Promise<void> = Promise.resolve();
let clock = Date.UTC(2026, 0, 1);
Date.now = () => clock;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  if (url.hostname === 'api.github.com') {
    // Let the harness take a copy of the actual published static transport
    // before commit/AI enrichment mutate its nodes and append author edges.
    await historyGate;
    const match = /^\/repos\/gold-fixtures\/([^/]+)\/commits(?:\/(a{40}))?$/.exec(url.pathname);
    const file = match && filesForHistory.get(match[1]);
    if (match && file) return Response.json(match[2] ? { files: [{ filename: file }] } : [{
      sha: 'a'.repeat(40), commit: { author: { name: 'Fixture Author', date: '2026-01-01T00:00:00Z' }, message: 'Fixture commit' },
    }]);
  }
  if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.endsWith(':generateContent')) {
    assert.equal(typeof init?.body, 'string');
    const digest = createHash('sha256').update(String(init?.body)).digest('hex');
    clock += 5_000; // time spent by this synthetic provider, not real sleeps
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: `Fixture analysis ${digest}` }] } }] });
  }
  unexpected.push(url.origin + url.pathname);
  throw new Error('Unexpected outbound request in gold capture');
};

function timestamp(value: string | null) {
  if (value === null) return null;
  assert.equal(new Date(value).toISOString(), value);
  return '<ISO timestamp>';
}
function working(nodes: WorkingNode[]) {
  return structuredClone(nodes).sort((a, b) => compare(a.node.id, b.node.id));
}

if (onlyFixture !== undefined) assert.ok(fixtureNames.includes(onlyFixture), 'unknown fixture');
for (const name of onlyFixture === undefined ? fixtureNames : [onlyFixture]) {
  cpSync(join(fixtures, name), name, { recursive: true });
  // No parent checkout history, user Git configuration or real GitHub origin.
  const repoUrl = `https://github.com/gold-fixtures/${name}`;
  execFileSync('git', ['init', '--quiet', '--template=', name]);
  execFileSync('git', ['-C', name, 'remote', 'add', 'origin', repoUrl]);
  const files = collectLocalSources(name);
  const first = await runStage1(files);
  const stage1 = structuredClone(first); // classification annotates its input
  assert.ok(first.parsed.length, name);
  filesForHistory.set(name, first.parsed[0].file.path);
  const tree = Object.keys(files);
  const second = runStage2(first, { repoName: name, repoUrl, packageJson: files['package.json'] ?? null,
    requirementsTxt: files['requirements.txt'] ?? null, pyprojectToml: files['pyproject.toml'] ?? null,
    allFiles: files, tree, commitHistory: [] });
  const stage2 = { ...second, nodes: working(second.nodes) }; // verification prunes in place
  const third = runStage3(second.nodes, files, new Set(tree));
  const stage3 = { ...third, nodes: working(third.nodes) };
  const job = createJob(repoUrl, 'fixture-index', name);
  let releaseHistory!: () => void;
  historyGate = new Promise<void>(resolveGate => { releaseHistory = resolveGate; });
  await runPipeline(job);
  assert.ok(job.result, `${name}: no static result`);
  const published = structuredClone(job.result);
  const staticResult = { ...published, ...sortedGraph(published) };
  releaseHistory();
  const deadline = performance.now() + 10_000;
  while (!['completed', 'failed', 'cancelled'].includes(job.status) && performance.now() < deadline) await pause(5);
  assert.equal(job.status, 'completed', `${name}: ${job.error ?? job.status}`);
  assert.ok(job.result);
  assert.equal(job.stages.length, 7);
  assert.ok(job.stages.every(s => s.status === 'done'));
  assert.equal(job.commitsProcessed, 1);
  assert.ok(job.result.nodes.every(n => n.ai_analysis.startsWith('Fixture analysis ')), `${name}: enrichment fell back`);
  assert.match(job.id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  const orchestrator = { ...job, id: '<job UUID>', createdAt: timestamp(job.createdAt), updatedAt: timestamp(job.updatedAt),
    stages: job.stages.map(s => ({ ...s, startedAt: timestamp(s.startedAt), finishedAt: timestamp(s.finishedAt) })),
    result: { ...job.result, ...sortedGraph(job.result) } };
  writeSnapshot(output, name, { stage1, stage2, stage3, staticResult, orchestrator });
}

assert.deepEqual(unexpected, []);
if (onlyFixture !== undefined) process.exit(0);

// An OS-assigned loopback port, scoped to this bounded worker. Local frontend
// handlers proxy to this actual Express router, not a fabricated job response.
const server = buildApp().listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const health = await captureResponse(await http(`${origin}/api/health`), 200);
  const unknown = await captureResponse(await http(`${origin}/api/analyze?job_id=unknown`), 404);
  const list = await captureResponse(await http(`${origin}/api/analyze`), 200);
  writeSnapshot(output, 'api-backend', { health: health.contract, missingJob: unknown.contract, list: list.contract });
  for (const mode of ['local', 'signed-out']) {
    await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/gold-web.mts', output, mode, join(source, 'express-app')], {
      cwd: root, timeout: 25_000, env: { ...process.env, DEVGRAPH_LOCAL: mode === 'local' ? '1' : '0',
        BACKEND_API_URL: origin, DEVGRAPH_LOCAL_DATA_DIR: join(scratch, 'store'), GEMINI_API_KEYS: '', GEMINI_API_KEY: '' },
    });
  }
  assert.deepEqual(unexpected, []);
} finally {
  server.closeAllConnections();
  await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));
}
