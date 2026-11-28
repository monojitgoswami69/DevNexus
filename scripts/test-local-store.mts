import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock, test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const crashExit = 73;
const quarantineTime = Date.UTC(2026, 0, 1);

function sandbox(t: TestContext) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'devgraph-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'data.json');
  function run(mode: string) {
    const result = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--worker', mode], {
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: dir, NODE_ENV: 'test',
        DEVGRAPH_LOCAL: '1', DEVGRAPH_LOCAL_DATA_DIR: dir, AUTH_SECRET: 'fixture-secret' },
      encoding: 'utf8', timeout: 10_000,
    });
    if (result.error) throw result.error;
    return result;
  }
  return { dir, file, run };
}

async function worker(mode: string) {
  const file = join(process.env.DEVGRAPH_LOCAL_DATA_DIR!, 'data.json');
  if (mode === 'list' || mode === 'corrupt' || mode.startsWith('fault:')) {
    let faults = 0;
    if (mode.startsWith('fault:')) {
      const read = fs.readFileSync;
      mock.method(fs, 'readFileSync', (...args: Parameters<typeof read>) => {
        if (args[0] === file && faults === 0) {
          faults++;
          throw Object.assign(new Error('Injected store read failure'), { code: mode.slice(6) });
        }
        return read(...args);
      });
      syncBuiltinESMExports();
    }
    if (mode === 'corrupt') mock.method(Date, 'now', () => quarantineTime);
    const { GET } = await import('../app/api/indexes/route');
    const response = await GET();
    // A read-only repository retry in the same process must see the original
    // row once I/O recovers. Unlike GET it does not provision a demo index.
    const { localRepo } = await import('../lib/localStore');
    const recovered = mode.startsWith('fault:') && (await localRepo.listIndexesForUser('local-user', [])).some(row => row.repoName === 'seed');
    console.log(JSON.stringify({ status: response.status, body: await response.json(), faults, recovered }));
    return;
  }
  if (mode === 'crash') {
    const fsync = fs.fsyncSync, rename = fs.renameSync;
    let synced = false;
    fs.fsyncSync = fd => {
      fsync(fd);
      synced = fs.fstatSync(fd).ino === fs.statSync(`${file}.tmp`).ino;
    };
    fs.renameSync = (from, to) => {
      if (from === `${file}.tmp` && to === file && synced) process.exit(crashExit);
      rename(from, to);
    };
    syncBuiltinESMExports();
  }
  const { localRepo } = await import('../lib/localStore');
  await localRepo.createIndexRow({ userId: 'local-user', repoName: mode, repoUrl: '/fixture',
    visibility: 'Private', status: 'Queued', progress: 15, nodesCount: '0', shareCode: mode });
  // The non-crashing child exits naturally after the debounce and disk write.
}

if (process.argv[2] === '--worker') {
  await worker(process.argv[3]);
} else {
  test('a crash before rename keeps the prior snapshot; the next write replaces the stray temp file', t => {
    const { file, run } = sandbox(t);
    const seed = run('seed');
    assert.equal(seed.status, 0, seed.stderr);
    const prior = fs.readFileSync(file, 'utf8');
    assert.equal(JSON.parse(prior).indexes[0].repoName, 'seed');
    const crash = run('crash');
    assert.equal(fs.readFileSync(file, 'utf8'), prior, 'the live snapshot must not change before rename');
    assert.equal(crash.status, crashExit, crash.stderr);
    assert.equal(JSON.parse(fs.readFileSync(`${file}.tmp`, 'utf8')).indexes[1].repoName, 'crash');
    const next = run('next');
    assert.equal(next.status, 0, next.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).indexes.map((row: { repoName: string }) => row.repoName), ['seed', 'next']);
    assert.equal(fs.existsSync(`${file}.tmp`), false);
  });

  for (const code of ['EIO', 'EACCES', 'EMFILE']) {
    test(`GET /api/indexes fails on ${code}, preserves the file and retries the next read`, t => {
      const { file, run } = sandbox(t);
      const seed = run('seed');
      assert.equal(seed.status, 0, seed.stderr);
      const prior = fs.readFileSync(file);
      const request = run(`fault:${code}`);
      assert.equal(request.status, 0, request.stderr);
      const { status, body, faults, recovered } = JSON.parse(request.stdout);
      assert.deepEqual({ status, faults, recovered, unchanged: prior.equals(fs.readFileSync(file)) },
        { status: 500, faults: 1, recovered: true, unchanged: true });
      assert.equal(typeof body.error, 'string');
    });
  }

  test('an unrecognized but syntactically valid store must not be overwritten as empty', t => {
    const { file, run } = sandbox(t);
    const bytes = JSON.stringify({ version: 1, users: [], indexes: { saved: 'unexpected format' }, sharedAccess: [] });
    fs.writeFileSync(file, bytes);
    const result = run('list');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual([JSON.parse(result.stdout).status, fs.readFileSync(file, 'utf8') === bytes], [500, true]);
  });

  test('invalid JSON is quarantined byte-for-byte, without replacing older evidence', t => {
    const { dir, file, run } = sandbox(t);
    const damaged = Buffer.from('{"indexes":[{"repoName":"private fixture"');
    const older = `${file}.corrupt-${quarantineTime}`;
    fs.writeFileSync(older, 'older evidence');
    fs.writeFileSync(file, damaged);
    const request = run('corrupt');
    assert.equal(request.status, 0, request.stderr);
    assert.equal(JSON.parse(request.stdout).status, 500, 'surface the failed load to the detecting request');
    assert.equal(fs.existsSync(file), false);
    const backups = fs.readdirSync(dir).filter(name => /^data\.json\.corrupt-\d+$/.test(name));
    assert.equal(backups.length, 2);
    const backup = join(dir, backups.find(name => join(dir, name) !== older)!);
    assert.deepEqual(fs.readFileSync(backup), damaged);
    assert.equal(fs.readFileSync(older, 'utf8'), 'older evidence');
    assert.ok(request.stderr.includes(backup), 'log the recovery path');
    assert.ok(!request.stderr.includes('private fixture'), 'never log the damaged payload');
    const next = run('list');
    assert.equal(next.status, 0, next.stderr);
    assert.equal(JSON.parse(next.stdout).status, 200, 'start fresh on the next request');
    assert.deepEqual(fs.readFileSync(backup), damaged);
  });
}
