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
import { enrichGraph } from '../src/enrichment';
import { workerServer } from '../src/http';
import { runStage1 } from '../src/pipeline/stage1-ast';
import { runStage2 } from '../src/pipeline/stage2-classify';
import { runStage3 } from '../src/pipeline/stage3-verify';
import type { WorkingNode } from '../src/pipeline/types';
import { collectRepository } from '../src/repository';
import { buildStaticGraph } from '../src/static-graph';
import { JobWorker } from '../src/worker';
import { collectLocalSources } from './collect-local.mts';

const [scratch, output, onlyFixture] = process.argv.slice(2);
const fixtures = fileURLToPath(new URL('../fixtures/', import.meta.url));
const root = resolve(fixtures, '../..');
const fixtureNames = readdirSync(fixtures, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== '__gold__').map(e => e.name).sort(compare);
const source = join(scratch!, 'input');
mkdirSync(source);
process.chdir(source);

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
  const repoUrl = `https://github.com/gold-fixtures/${name}`;
  execFileSync('git', ['init', '--quiet', '--template=', name]);
  execFileSync('git', ['-C', name, 'remote', 'add', 'origin', repoUrl]);
  const files = collectLocalSources(name);
  const first = await runStage1(files);
  const stage1 = structuredClone(first);
  assert.ok(first.parsed.length, name);
  const tree = Object.keys(files);
  const second = runStage2(first, {
    repoName: name,
    repoUrl,
    packageJson: files['package.json'] ?? null,
    requirementsTxt: files['requirements.txt'] ?? null,
    pyprojectToml: files['pyproject.toml'] ?? null,
    allFiles: files,
    tree,
    commitHistory: [],
  });
  const stage2 = { ...second, nodes: working(second.nodes) };
  const third = runStage3(second.nodes, files, new Set(tree));
  const stage3 = { ...third, nodes: working(third.nodes) };

  const signal = new AbortController().signal;
  const collected = await collectRepository(join(source, name), signal);
  const staticGraph = await buildStaticGraph(join(source, name), collected, repoUrl, name, signal, () => {});
  const staticResult = { ...staticGraph, ...sortedGraph(staticGraph) };

  const enriched = structuredClone(staticGraph);
  const enrichment = await enrichGraph(enriched, {
    files: collected.files,
    signal,
    provider: async (prompt) => {
      const digest = createHash('sha256').update(prompt).digest('hex').slice(0, 16);
      return { summary: `Fixture analysis ${digest}`, findings: [], dependencies: [] };
    },
  });
  assert.equal(enrichment.analyzed, enriched.nodes.length, `${name}: enrichment incomplete`);

  const workerState = join(scratch!, `worker-${name}`);
  const worker = new JobWorker({ stateDir: workerState });
  await worker.initialize();
  const prevKey = process.env.SARVAM_API_KEY;
  delete process.env.SARVAM_API_KEY;
  try {
    const started = await worker.start({ localPath: join(source, name) }, 'fixture-index');
    assert.ok(started);
    await started.staticReady;
    const deadline = performance.now() + 10_000;
    let job = await worker.get(started.job.job_id);
    while (job && !['completed', 'failed', 'cancelled'].includes(job.status) && performance.now() < deadline) {
      await pause(5);
      job = await worker.get(started.job.job_id);
    }
    assert.equal(job?.status, 'completed', `${name}: ${job?.error ?? job?.status}`);
    assert.match(job.job_id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    const localDir = join(source, name);
    const normalizeWorkerNodes = (nodes: typeof job.nodes = []) =>
      nodes.map((node) => node.type === 'Service' && node.git_repo === localDir ? { ...node, git_repo: `<fixture:${name}>` } : node);
    const workerSnapshot = {
      ...job,
      job_id: '<job UUID>',
      repo_url: `<fixture:${name}>`,
      created_at: timestamp(job.created_at),
      updated_at: timestamp(job.updated_at),
      ...sortedGraph({ nodes: normalizeWorkerNodes(job.nodes), edges: job.edges ?? [] }),
      enrichedSample: sortedGraph({ nodes: enriched.nodes, edges: enriched.edges }),
      enrichedCoverage: enrichment,
    };
    writeSnapshot(output!, name, { stage1, stage2, stage3, staticResult, worker: workerSnapshot });
  } finally {
    if (prevKey !== undefined) process.env.SARVAM_API_KEY = prevKey;
  }
}

if (onlyFixture !== undefined) process.exit(0);

const workerState = join(scratch!, 'worker-http');
const worker = new JobWorker({ stateDir: workerState });
await worker.initialize();
const server = workerServer(worker, { allowLocal: true });
server.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const health = await captureResponse(await fetch(`${origin}/api/health`), 200);
  const unknown = await captureResponse(await fetch(`${origin}/api/analyze?job_id=unknown`), 404);
  const invalid = await captureResponse(await fetch(`${origin}/api/analyze`), 400);
  writeSnapshot(output!, 'api-worker', { health: health.contract, missingJob: unknown.contract, missingQuery: invalid.contract });
  for (const mode of ['local', 'signed-out']) {
    await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/gold-web.mts', output!, mode, join(source, 'express-app')], {
      cwd: root,
      timeout: 25_000,
      env: {
        ...process.env,
        DEVGRAPH_LOCAL: mode === 'local' ? '1' : '0',
        BACKEND_API_URL: origin,
        DEVGRAPH_LOCAL_DATA_DIR: join(scratch!, 'store'),
        SARVAM_API_KEY: '',
      },
    });
  }
} finally {
  server.closeAllConnections();
  await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));
}
