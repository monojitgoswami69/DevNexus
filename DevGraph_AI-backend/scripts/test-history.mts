import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchFullCommitHistory, fetchLocalRepository } from '../src/lib/pipeline/repo-fetch';
import { createJob, runPipeline } from '../src/lib/pipeline/orchestrator';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as settle } from 'node:timers/promises';

const ref = { owner: 'fixture', repo: 'history' };
test('an inaccessible source root and a rejected callback retain their failure codes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'devgraph-source-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const missing = join(root, 'missing');
  await assert.rejects(fetchLocalRepository(missing), { code: 'SOURCE_UNREADABLE' });
  process.env.DEVGRAPH_FRONTEND_URL = 'https://fixture.invalid';
  process.env.DEVGRAPH_INTERNAL_SECRET = 'fixture';
  const messages: string[] = [];
  t.mock.method(console, 'log', (s: string) => messages.push(s));
  t.mock.method(console, 'error', (s: string) => messages.push(s));
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(Response.json({}, { status: 403 })));
  const job = createJob('fixture', 'fixture-index', missing);
  await runPipeline(job);
  await settle();
  assert.equal(job.status, 'failed');
  assert.ok(messages.some(s => s.includes('CALLBACK_REJECTED: HTTP 403')));
  assert.ok(!messages.some(s => s.includes('callback sent')));
});
test('distinguish a verified empty history from an unavailable or malformed one', async t => {
  let reply: unknown = [];
  let status = 200;
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(Response.json(reply, { status })));
  assert.equal((await fetchFullCommitHistory(ref)).incomplete, undefined);
  status = 404;
  assert.equal((await fetchFullCommitHistory(ref)).incomplete?.code, 'HISTORY_HTTP_ERROR');
  status = 200;
  reply = [{ sha: null }];
  assert.equal((await fetchFullCommitHistory(ref)).incomplete?.code, 'HISTORY_INVALID_RESPONSE');
});

test('retain valid commits when a changed-files response is malformed', async t => {
  t.mock.method(globalThis, 'fetch', (url: string) => Promise.resolve(Response.json(url.includes('?')
    ? [{ sha: 'abcdef123456', commit: { message: 'one', author: { name: 'Tester', date: '2026-01-01' } } }]
    : { files: [{ filename: 1 }] })));
  const history = await fetchFullCommitHistory(ref);
  assert.equal(history.commits.length, 1);
  assert.equal(history.fileCommits.size, 0);
  assert.equal(history.incomplete?.code, 'HISTORY_INVALID_RESPONSE');
});
