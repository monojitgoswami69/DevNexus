import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { workerServer } from "../src/http";
import { collectRepository, normalizeGithubUrl } from "../src/repository";
import { JobWorker, type Job } from "../src/worker";

test("GitHub URL normalization accepts recognized forms and discards impersonations", () => {
  assert.equal(normalizeGithubUrl("git@github.com:octo/example.git"), "https://github.com/octo/example");
  for (const input of [
    "https://github.com.evil.example/octo/example", "https://git:secret@github.com/octo/example",
    "https://github.com/octo/example?token=secret", "https://github.com/octo/../example",
  ]) assert.equal(normalizeGithubUrl(input), undefined);
});

test("compatibility ignores frontend sidecars, docs, symlinks, and vendored sources", async () => {
  const root = await mkdtemp(join(tmpdir(), "devatlas-files-"));
  try {
    await mkdir(join(root, "node_modules"));
    for (const name of ["ui.jsx", "component.tsx", "worker.mjs", "entry.cjs", "config.mts", "script.cts", "app.py",
      "main.go", "App.java", "style.scss", "index.html", "README.md", "vendor.min.js", "node_modules/other.rs"]) {
      await writeFile(join(root, name), "placeholder");
    }
    await symlink(join(root, "main.go"), join(root, "linked.rb"));
    const files = await collectRepository(root, new AbortController().signal);
    assert.deepEqual(files.compatibility, { supported_files: 7, source_files: 9, fraction: 7 / 9, threshold: 0.5 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("worker authorizes polling, indexes mixed source, and restores durable results", async (t) => {
  delete process.env.SARVAM_API_KEY;
  const root = await mkdtemp(join(tmpdir(), "devatlas-worker-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stateDir = join(root, "worker-state");
  const mixed = join(root, "mixed");
  const unsupported = join(root, "unsupported");
  await mkdir(mixed);
  await mkdir(unsupported);
  await writeFile(join(mixed, "api.py"), "from fastapi import FastAPI\napp = FastAPI()\n@app.get('/health')\ndef health():\n    return {'ok': True}\n");
  await writeFile(join(mixed, "view.jsx"), "export function Badge() { return <div>OK</div>; }\n");
  await writeFile(join(mixed, "page.html"), "<!doctype html><title>Example</title>");
  await writeFile(join(unsupported, "script.py"), "print('hello')\n");
  await writeFile(join(unsupported, "main.go"), "package main\n");
  await writeFile(join(unsupported, "App.java"), "class App {}\n");

  const worker = new JobWorker({ stateDir });
  await worker.initialize();
  const server = workerServer(worker, { token: "private-worker-secret", allowLocal: true });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const headers = { Authorization: "Bearer private-worker-secret", "Content-Type": "application/json" };

  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  assert.equal((await fetch(`${base}/api/analyze`)).status, 401);
  assert.equal((await fetch(`${base}/api/analyze`, {
    method: "POST", headers, body: JSON.stringify({ repo_url: "https://github.com.evil.example/owner/repo", github_token: "secret" }),
  })).status, 400);
  const response = await fetch(`${base}/api/analyze`, {
    method: "POST", headers, body: JSON.stringify({ local_path: mixed, index_id: "index-1", wait: true }),
  });
  assert.equal(response.status, 200);
  let result = await response.json() as Job;
  const url = `${base}/api/analyze?job_id=${result.job_id}`;
  assert.equal((await fetch(`${url}&index_id=unrelated`, { headers })).status, 404);
  for (let attempt = 0; result.status !== "completed" && attempt < 50; attempt++) {
    await sleep(10);
    result = await (await fetch(url, { headers })).json() as Job;
  }
  assert.equal(result.status, "completed");
  assert.equal(result.compatibility?.fraction, 1);
  assert(result.nodes?.some((node) => node.type === "APIEndpoint" && node.path === "/health"));
  assert(result.nodes?.some((node) => node.name === "Badge"));
  assert.equal(result.enrichment?.analyzed, 0);
  assert.equal(result.enrichment?.failed, result.nodes?.length);
  assert.match(result.enrichment?.reason ?? "", /missing/i);

  const rejected = await fetch(`${base}/api/analyze`, {
    method: "POST", headers, body: JSON.stringify({ local_path: unsupported, wait: true }),
  });
  assert.equal(rejected.status, 422);
  const unsupportedJob = await rejected.json() as Job;
  assert.equal(unsupportedJob.compatibility?.fraction, 1 / 3);
  assert.match(unsupportedJob.error ?? "", /50%/);

  const persisted = JSON.parse(await readFile(join(stateDir, `${result.job_id}.json`), "utf8")) as Job;
  const restarted = new JobWorker({ stateDir });
  await restarted.initialize();
  assert.deepEqual(await restarted.get(result.job_id), persisted);
});

test("a burst of submissions respects worker capacity and releases it after cancellation", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "devatlas-worker-burst-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source");
  await mkdir(source);
  await writeFile(join(source, "index.ts"), "export function hello() { return 'hello'; }\n");

  const worker = new JobWorker({ stateDir: join(root, "state"), maxActive: 3 });
  await worker.initialize();
  const attempts = await Promise.all(Array.from({ length: 24 }, (_, i) =>
    worker.start({ localPath: source }, `index-${i}`, `run-${i}`),
  ));
  const accepted = attempts.filter((entry) => entry !== undefined);
  assert.equal(accepted.length, 3);
  assert.equal(new Set(accepted.map(({ job }) => job.job_id)).size, 3);

  for (const { job } of accepted) assert.equal(worker.cancel(job.job_id), true);
  for (const { job, staticReady } of accepted) {
    await staticReady;
    assert.equal((await worker.get(job.job_id))?.status, "cancelled");
    assert.equal(worker.cancel(job.job_id), false);
  }

  const next = await worker.start({ localPath: source }, "next-index", "next-run");
  assert(next);
  assert.equal(worker.cancel(next.job.job_id), true);
  await next.staticReady;
  assert.equal((await worker.get(next.job.job_id))?.status, "cancelled");
});

test("worker retries callbacks and replays the pending callback queue after restart", async (t) => {
  delete process.env.SARVAM_API_KEY;
  const root = await mkdtemp(join(tmpdir(), "devatlas-worker-reports-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stateDir = join(root, "worker-state");
  const source = join(root, "source");
  await mkdir(source);
  await writeFile(join(source, "index.ts"), "export function hello() { return 'hello'; }\n");

  const attempts = new Map<string, number>();
  const worker = new JobWorker({
    stateDir,
    report: async (job) => {
      const count = (attempts.get(job.status) ?? 0) + 1;
      attempts.set(job.status, count);
      if (job.status === "graph_built" && count < 3) throw new Error("temporary callback outage");
      if (job.status === "completed") throw new Error("callback remains unavailable");
    },
  });
  await worker.initialize();
  const started = await worker.start({ localPath: source }, "index-1", "run-123");
  assert(started);
  await started.staticReady;

  let job = await worker.get(started.job.job_id);
  for (let attempt = 0; job?.status !== "completed" && attempt < 100; attempt++) {
    await sleep(10);
    job = await worker.get(started.job.job_id);
  }
  assert.equal(job?.status, "completed");
  for (let attempt = 0; (attempts.get("completed") ?? 0) < 3 && attempt < 100; attempt++) await sleep(10);
  assert.equal(attempts.get("graph_built"), 3, "graph_built callback should use the bounded retry policy");
  assert.equal(attempts.get("completed"), 3, "failed callback should stop after the bounded retries");

  const pendingPath = join(stateDir, `.reports-${started.job.job_id}.json`);
  const pending = JSON.parse(await readFile(pendingPath, "utf8")) as Job[];
  assert.deepEqual(pending.map((item) => item.status), ["completed"]);
  assert.equal(pending[0]?.run_id, "run-123");

  const replayed: Job[] = [];
  const restarted = new JobWorker({ stateDir, report: async (item) => { replayed.push(item); } });
  await restarted.initialize();
  for (let attempt = 0; replayed.length === 0 && attempt < 100; attempt++) await sleep(10);
  assert.deepEqual(replayed.map((item) => item.status), ["completed"]);
  assert.equal(replayed[0]?.run_id, "run-123");
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await readFile(pendingPath, "utf8");
      await sleep(10);
    } catch (error) {
      assert.equal((error as NodeJS.ErrnoException).code, "ENOENT");
      break;
    }
  }
  await assert.rejects(readFile(pendingPath, "utf8"), { code: "ENOENT" });
});

test("cancelling enrichment retains explicit static-graph coverage", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "devatlas-worker-cancel-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source");
  await mkdir(source);
  await writeFile(join(source, "index.ts"), "export function hello() { return 'hello'; }\n");

  const previousKey = process.env.SARVAM_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.SARVAM_API_KEY = "synthetic-test-key";
  let beginEnrichment!: () => void;
  const enrichmentStarted = new Promise<void>((resolve) => { beginEnrichment = resolve; });
  globalThis.fetch = (async (_input, init) => new Promise<Response>((_resolve, reject) => {
    beginEnrichment();
    const signal = init?.signal;
    if (signal?.aborted) reject(new DOMException("Aborted", "AbortError"));
    else signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  })) as typeof fetch;

  try {
    const worker = new JobWorker({ stateDir: join(root, "worker-state") });
    await worker.initialize();
    const started = await worker.start({ localPath: source }, undefined);
    assert(started);
    await started.staticReady;
    await enrichmentStarted;
    assert.equal(worker.cancel(started.job.job_id), true);

    let job = await worker.get(started.job.job_id);
    for (let attempt = 0; job?.status !== "cancelled" && attempt < 100; attempt++) {
      await sleep(10);
      job = await worker.get(started.job.job_id);
    }
    assert.equal(job?.status, "cancelled");
    assert.equal(job?.enrichment?.analyzed, 0);
    assert.equal(job?.enrichment?.failed, job?.nodes?.length);
    assert.match(job?.enrichment?.reason ?? "", /static graph is available/i);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = previousKey;
  }
});

test("startup replay is background work and a held callback does not block later outbox writes", async (t) => {
  delete process.env.SARVAM_API_KEY;
  const root = await mkdtemp(join(tmpdir(), "devatlas-worker-held-report-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stateDir = join(root, "worker-state");
  const startupId = "11111111-1111-4111-8111-111111111111";
  await mkdir(stateDir);
  const startupJob: Job = {
    job_id: startupId,
    repo_url: "local-repo",
    status: "completed",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    progress: { fraction: 1 },
    error: null,
  };
  await writeFile(join(stateDir, `.reports-${startupId}.json`), JSON.stringify([startupJob]));

  let releaseStartup!: () => void;
  let releaseGraphBuilt!: () => void;
  let startupCallback!: () => void;
  let graphBuiltCallback!: () => void;
  const startupHeld = new Promise<void>((resolve) => { releaseStartup = resolve; });
  const graphBuiltHeld = new Promise<void>((resolve) => { releaseGraphBuilt = resolve; });
  const startupStarted = new Promise<void>((resolve) => { startupCallback = resolve; });
  const graphBuiltStarted = new Promise<void>((resolve) => { graphBuiltCallback = resolve; });
  let pendingPath: string | undefined;

  try {
    const worker = new JobWorker({
      stateDir,
      report: async (job) => {
        if (job.job_id === startupId) {
          startupCallback();
          await startupHeld;
        } else if (job.status === "graph_built") {
          graphBuiltCallback();
          await graphBuiltHeld;
        }
      },
    });
    await worker.initialize();
    await startupStarted;

    const source = join(root, "source");
    await mkdir(source);
    await writeFile(join(source, "index.ts"), "export function hello() { return 'hello'; }\n");
    const started = await worker.start({ localPath: source }, undefined);
    assert(started);
    await started.staticReady;
    await graphBuiltStarted;

    pendingPath = join(stateDir, `.reports-${started.job.job_id}.json`);
    let pending: Job[] = [];
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        pending = JSON.parse(await readFile(pendingPath, "utf8")) as Job[];
      } catch { /* The terminal callback may not have been appended yet. */ }
      if (pending.some((job) => job.status === "completed")) break;
      await sleep(10);
    }
    assert.deepEqual(pending.map((job) => job.status), ["graph_built", "completed"]);

    releaseStartup();
    releaseGraphBuilt();
    const startupPath = join(stateDir, `.reports-${startupId}.json`);
    for (let attempt = 0; attempt < 100; attempt++) {
      const paths = [startupPath, pendingPath];
      const existing = await Promise.all(paths.map(async (path) => {
        try { await readFile(path, "utf8"); return true; }
        catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
      }));
      if (existing.every((value) => !value)) break;
      await sleep(10);
    }
    await assert.rejects(readFile(startupPath, "utf8"), { code: "ENOENT" });
    await assert.rejects(readFile(pendingPath, "utf8"), { code: "ENOENT" });
  } finally {
    releaseStartup();
    releaseGraphBuilt();
  }
});

test("startup adopts an undelivered terminal snapshot and isolates damaged state", async (t) => {
  const stateDir = await mkdtemp(join(tmpdir(), "devatlas-worker-recovery-"));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const id = "11111111-1111-4111-8111-111111111111";
  const damagedJobId = "22222222-2222-4222-8222-222222222222";
  const damagedQueueId = "33333333-3333-4333-8333-333333333333";
  const timestamp = "2026-01-01T00:00:00.000Z";
  const graphBuilt: Job = {
    job_id: id,
    repo_url: "local-repo",
    status: "graph_built",
    created_at: timestamp,
    updated_at: timestamp,
    progress: { fraction: 0.6 },
    error: null,
    nodes: [],
    edges: [],
  };
  const completed: Job = {
    ...graphBuilt,
    status: "completed",
    progress: { fraction: 1 },
    enrichment: { total: 0, analyzed: 0, failed: 0 },
  };
  const damagedQueueJob: Job = { ...graphBuilt, job_id: damagedQueueId };
  const interruptedId = "44444444-4444-4444-8444-444444444444";
  const legacyId = "55555555-5555-4555-8555-555555555555";
  const legacyCompleted = { ...completed, job_id: legacyId };
  await Promise.all([
    writeFile(join(stateDir, `${id}.json`), JSON.stringify(graphBuilt)),
    writeFile(join(stateDir, `.reports-${id}.json`), JSON.stringify([graphBuilt, completed])),
    writeFile(join(stateDir, `${damagedJobId}.json`), "{"),
    writeFile(join(stateDir, `${damagedQueueId}.json`), JSON.stringify(damagedQueueJob)),
    writeFile(join(stateDir, `.reports-${damagedQueueId}.json`), "[null]"),
    writeFile(join(stateDir, `${interruptedId}.json`), JSON.stringify({ ...graphBuilt, job_id: interruptedId })),
    writeFile(join(stateDir, `${legacyId}.json`), JSON.stringify(legacyCompleted)),
    writeFile(join(stateDir, `.reports-${legacyId}.json`), JSON.stringify([{ ...graphBuilt, job_id: legacyId }])),
    writeFile(join(stateDir, `.write-reports-${id}.json`), "{"),
  ]);
  const replayed: Job[] = [];
  const worker = new JobWorker({ stateDir, report: async (job) => { replayed.push(job); } });
  await worker.initialize();

  assert.equal(await worker.get(damagedJobId), undefined);
  assert.deepEqual(await worker.get(id), completed);
  assert.match((await worker.get(damagedQueueId))?.enrichment?.reason ?? "", /interrupted/);
  assert.match((await worker.get(interruptedId))?.enrichment?.reason ?? "", /interrupted/);
  await assert.rejects(readFile(join(stateDir, `.write-reports-${id}.json`)), { code: "ENOENT" });
  for (let attempt = 0; attempt < 100; attempt++) {
    const pending = await Promise.all([id, damagedQueueId, interruptedId, legacyId].map(async (jobId) => {
      try { await readFile(join(stateDir, `.reports-${jobId}.json`)); return true; }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
    }));
    if (pending.every((value) => !value)) break;
    await sleep(10);
  }
  assert.deepEqual(replayed.filter((job) => job.job_id === id), [graphBuilt, completed]);
  assert.deepEqual(replayed.filter((job) => job.job_id === damagedQueueId).map((job) => job.status), ["completed"]);
  assert.deepEqual(replayed.filter((job) => job.job_id === interruptedId).map((job) => job.status), ["completed"]);
  assert.deepEqual(replayed.filter((job) => job.job_id === legacyId), [{ ...graphBuilt, job_id: legacyId }, legacyCompleted]);
});

test("resumes interrupted AI enrichment on worker restart without re-analyzing checkpointed nodes", async (t) => {
  const stateDir = await mkdtemp(join(tmpdir(), "devatlas-worker-resume-"));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const id = "66666666-6666-4666-8666-666666666666";
  const now = new Date().toISOString();
  const partialJob: Job = {
    job_id: id,
    repo_url: "https://github.com/octo/example",
    status: "analyzing",
    created_at: now,
    updated_at: now,
    progress: { fraction: 0.8 },
    error: null,
    nodesAnalyzed: 1,
    nodes: [
      {
        id: "fn-done",
        name: "doneHelper",
        type: "Function",
        file_path: "app.ts",
        line_range: { start: 1, end: 1 },
        signature: "function doneHelper()",
        visibility: "public",
        complexity: 1,
        tested_by: [],
        direct_dependencies: [],
        direct_dependents: [],
        commit_history: [],
        ai_analysis: "Already enriched.",
        metadata: { ai_analysis: { summary: "Already enriched.", findings: [], dependencies: [] } },
      },
      {
        id: "fn-todo",
        name: "todoCaller",
        type: "Function",
        file_path: "app.ts",
        line_range: { start: 2, end: 2 },
        signature: "function todoCaller()",
        visibility: "public",
        complexity: 1,
        tested_by: [],
        direct_dependencies: [],
        direct_dependents: [],
        commit_history: [],
        ai_analysis: "",
      },
    ],
    edges: [{ id: "e1", source: "fn-todo", target: "fn-done", label: "CALLS" }],
  };
  await Promise.all([
    writeFile(join(stateDir, `${id}.json`), JSON.stringify(partialJob)),
    writeFile(join(stateDir, `.sources-${id}.json`), JSON.stringify({ "app.ts": "const doneHelper = () => 1;\nconst todoCaller = () => doneHelper();" })),
  ]);

  const previousKey = process.env.SARVAM_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.SARVAM_API_KEY = "synthetic-test-key";
  const seenPrompts: string[] = [];
  globalThis.fetch = (async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
    const input = JSON.parse(body.messages[1]!.content) as { node: { name: string } };
    seenPrompts.push(input.node.name);
    return Response.json({
      choices: [{
        finish_reason: "stop",
        message: { content: JSON.stringify({ summary: "Resumed caller analysis.", findings: [], dependencies: [] }) },
      }],
    });
  }) as typeof fetch;

  try {
    const replayed: Job[] = [];
    const worker = new JobWorker({ stateDir, report: async (job) => { replayed.push(job); } });
    await worker.initialize();

    let finished = await worker.get(id);
    for (let attempt = 0; finished?.status !== "completed" && attempt < 200; attempt++) {
      await sleep(20);
      finished = await worker.get(id);
    }
    assert.equal(finished?.status, "completed");
    assert.deepEqual(seenPrompts, ["todoCaller"]);
    assert.deepEqual(finished?.enrichment, { total: 2, analyzed: 2, failed: 0 });
    assert.equal(finished?.nodes?.[1]?.ai_analysis, "Resumed caller analysis.");
    await assert.rejects(readFile(join(stateDir, `.sources-${id}.json`), "utf8"), { code: "ENOENT" });
    for (let attempt = 0; replayed.length === 0 && attempt < 100; attempt++) await sleep(10);
    assert.equal(replayed.at(-1)?.status, "completed");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = previousKey;
  }
});

test("post-enrichment stage attaches 384-dim embeddings for every node", async (t) => {
  delete process.env.SARVAM_API_KEY;
  const root = await mkdtemp(join(tmpdir(), "devatlas-worker-embed-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source");
  await mkdir(source);
  await writeFile(join(source, "auth.ts"), "export function verifySession() { return true; }\n");

  const worker = new JobWorker({
    stateDir: join(root, "state"),
    embedder: async (texts) => texts.map((_, index) => Array.from({ length: 384 }, (__, dim) => (dim === index % 384 ? 1 : 0))),
  });
  await worker.initialize();
  const started = await worker.start({ localPath: source }, "idx-embed");
  assert(started);
  await started.staticReady;
  let job = await worker.get(started.job.job_id);
  for (let attempt = 0; job?.status !== "completed" && attempt < 100; attempt++) {
    await sleep(10);
    job = await worker.get(started.job.job_id);
  }
  assert.equal(job?.status, "completed");
  assert.equal(job?.embeddings?.dims, 384);
  assert.equal(job?.embeddings?.model, "Xenova/bge-small-en-v1.5");
  assert.equal(Object.keys(job?.embeddings?.vectors ?? {}).length, job?.nodes?.length);
});
