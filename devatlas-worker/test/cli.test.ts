import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { analyzeRepository } from "../src/cli/analyze";
import { inspectProjectStatus, loadSavedProject } from "../src/cli/storage";

const bin = fileURLToPath(new URL("../bin/devatlas.mjs", import.meta.url));
const repository = fileURLToPath(new URL("../fixtures/express-app", import.meta.url));
const run = promisify(execFile);

test("help and doctor distinguish required setup from optional features without leaking secrets", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-help-doctor-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const project = join(home, "project");
  await mkdir(project);
  const env = {
    ...process.env,
    DEVATLAS_HOME: join(home, "config"),
    SARVAM_API_KEY: "super-secret-doctor-key",
    NODE_NO_WARNINGS: "1",
  };
  const helpRes = await run(process.execPath, [bin, "help"], { cwd: project, env, timeout: 20_000 });
  assert.match(helpRes.stdout, /devatlas doctor/);
  assert.match(helpRes.stdout, /devatlas analyze/);
  assert.match(helpRes.stdout, /devatlas status/);
  assert.match(helpRes.stdout, /devatlas enrich/);
  assert.match(helpRes.stdout, /devatlas chat/);
  assert.match(helpRes.stdout, /devatlas serve/);
  assert.doesNotMatch(helpRes.stdout, /\btui\b/i);

  const doctorRes = await run(process.execPath, [bin, "doctor", project], { cwd: project, env, timeout: 20_000 });
  assert.match(doctorRes.stdout, /Required:/);
  assert.match(doctorRes.stdout, /✓ Node\.js runtime:/);
  assert.match(doctorRes.stdout, /✓ Git CLI:/);
  assert.match(doctorRes.stdout, /✓ Project storage:/);
  assert.match(doctorRes.stdout, /Optional:/);
  assert.match(doctorRes.stdout, /Sarvam AI key: configured/);
  assert.doesNotMatch(doctorRes.stdout + doctorRes.stderr, /super-secret-doctor-key/);

  const absent = join(home, "missing");
  await assert.rejects(run(process.execPath, [bin, "doctor", absent], { env, timeout: 20_000 }), {
    code: 1, stdout: /Project storage: .* does not exist/,
  });
  await assert.rejects(stat(absent), { code: "ENOENT" });
});

test("CLI config initializes privately, uses optional settings, and conceals the key", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-config-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { ...process.env, DEVATLAS_HOME: home, SARVAM_API_KEY: "", NODE_NO_WARNINGS: "1" };
  const invoke = (...args: string[]) => run(process.execPath, [bin, "config", ...args], { env, timeout: 20_000 });
  const path = join(home, "config.json");
  await invoke("init");
  if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o777, 0o600);
  const settings = { port: 4411, openBrowser: false, sarvamApiKey: "synthetic-key-do-not-print" };
  await writeFile(path, JSON.stringify(settings));
  const { stdout, stderr } = await invoke("init");
  assert.equal(await readFile(path, "utf8"), JSON.stringify(settings));
  assert.match(stdout, /Port: 4411/);
  assert.match(stdout, /Sarvam: configured/);
  assert.doesNotMatch(stdout + stderr, /synthetic-key-do-not-print/);
});

test("CLI workflow in temp project: prereq guards, analyze without creds, status, reopen, chat, and failed reanalysis safety", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-workflow-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const project = join(home, "repo");
  await cp(repository, project, { recursive: true });
  const env = {
    ...process.env,
    DEVATLAS_HOME: join(home, "config"),
    SARVAM_API_KEY: "synthetic-key",
    DEVATLAS_EMBEDDINGS: "0",
    NODE_NO_WARNINGS: "1",
  };

  // enrich and serve fail clearly before analyze
  await assert.rejects(
    run(process.execPath, [bin, "enrich", project], { env, timeout: 20_000 }),
    /Run `devatlas analyze` first/,
  );
  await assert.rejects(
    run(process.execPath, [bin, "serve", project, "--no-open"], { env, timeout: 20_000 }),
    /Run `devatlas analyze` first/,
  );

  // analyze without credentials (offline local static graph)
  const noCredEnv = { ...env, SARVAM_API_KEY: "" };
  const analyzeRes = await run(process.execPath, [bin, "analyze", project], { env: noCredEnv, timeout: 20_000 });
  assert.match(analyzeRes.stdout, /Saved static graph to .*\.devatlas/);
  assert.match(analyzeRes.stderr, /Embeddings step skipped or failed; static graph remains saved/);

  const statusRes = await run(process.execPath, [bin, "status", project], { env: noCredEnv, timeout: 20_000 });
  assert.match(statusRes.stdout, /✓ Analyzed:/);
  assert.match(statusRes.stdout, /Embedded: missing/);
  assert.match(statusRes.stdout, /Enriched: missing/);

  const reopened = await loadSavedProject(project);
  assert.ok(reopened?.graph.nodes.some((n) => n.name === "GET /v1/orders"));

  // interactive multi-turn chat without credentials
  const chatChild = spawn(process.execPath, [bin, "chat", project], {
    env: noCredEnv,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let chatOut = "";
  let chatErr = "";
  chatChild.stdout.setEncoding("utf8");
  chatChild.stderr.setEncoding("utf8");
  chatChild.stdout.on("data", (d: string) => { chatOut += d; });
  chatChild.stderr.on("data", (d: string) => { chatErr += d; });
  chatChild.stdin.write("What depends on listOrders?\nWhat depends on createOrder?\n/exit\n");
  chatChild.stdin.end();
  const [chatCode] = await new Promise<[number | null, NodeJS.Signals | null]>((res) =>
    chatChild.once("close", (c, s) => res([c, s])));
  assert.equal(chatCode, 0, chatErr);
  assert.match(chatOut, /Sarvam API key not configured/);
  assert.match(chatOut, /GET \/v1\/orders/);
  assert.match(chatOut, /POST \/v1\/orders/);
  assert.match(chatOut, /Exposed node\(s\):/);
  assert.match(chatOut, /fn-listorders-.*\| listOrders \(Function\)/);

  // failed reanalysis preserves last usable graph
  const savedBeforeFail = await readFile(join(project, ".devatlas", "graph.json"), "utf8");
  for (const entry of await import("node:fs/promises").then((m) => m.readdir(project))) {
    if (entry !== ".devatlas") await rm(join(project, entry), { recursive: true, force: true });
  }
  await writeFile(join(project, "notes.txt"), "not code\n");
  await assert.rejects(
    run(process.execPath, [bin, "analyze", project], { env: noCredEnv, timeout: 20_000 }),
  );
  assert.equal(await readFile(join(project, ".devatlas", "graph.json"), "utf8"), savedBeforeFail);
});

test("model-backed interactive CLI chat uses CLI tools (exposeNode, no browser tools) and hides source text", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-cli-chat-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const project = join(home, "repo");
  await mkdir(project);
  const sourceMarker = "private-source-marker-only-in-function-body";
  await writeFile(join(project, "fixture.ts"), `export function choosePath() { return "${sourceMarker}"; }\n`);

  const noCredEnv = { ...process.env, DEVATLAS_HOME: join(home, "config"), SARVAM_API_KEY: "", DEVATLAS_EMBEDDINGS: "0", NODE_NO_WARNINGS: "1" };
  await run(process.execPath, [bin, "analyze", project], { env: noCredEnv, timeout: 20_000 });

  const mock = join(home, "sarvam-mock.mjs");
  await writeFile(mock, `
import assert from "node:assert/strict";
let nodeId;
const model = "deepseekv4.1-flash-1017";
globalThis.fetch = async (url, request) => {
  const payload = JSON.parse(request.body);
  assert.equal(String(url), "https://api.sarvam.ai/v2/chat/completions");
  assert.equal(new Headers(request.headers).get("api-subscription-key"), "synthetic-chat-key");
  assert.ok(!request.body.includes(${JSON.stringify(sourceMarker)}));
  const result = (message, finish_reason) => Response.json({
    id:"test", model, created:1, object:"chat.completion",
    choices:[{index:0, finish_reason, message:{role:"assistant",...message}}],
  });
  const output = (name, id) => result({content:null, tool_calls:[
    {type:"function", id, function:{name,arguments:JSON.stringify({id:nodeId})}},
  ]}, "tool_calls");
  const responses = payload.messages.filter(message => message.role === "tool");
  if (!responses.length) {
    const names = payload.tools.map(t => t.function.name);
    assert.ok(names.includes("getNode"));
    assert.ok(names.includes("searchNodes"));
    assert.ok(names.includes("exposeNode"));
    assert.ok(!names.includes("highlightNode"), "CLI chat must not send browser highlightNode tool");
    assert.ok(!names.includes("analyzeBlastRadius"), "CLI chat must not send browser analyzeBlastRadius tool");
    assert.ok(!names.includes("predictGraphChangelog"), "CLI chat must not send browser predictGraphChangelog tool");
    nodeId = /fn-choosepath-[a-z0-9-]+/.exec(request.body)?.[0];
    assert.ok(nodeId);
    return output("getNode", "find-node");
  }
  if (responses.length === 1) return output("exposeNode", "expose-node");
  assert.equal(JSON.parse(responses[1].content).result.exposed, true);
  return result({content:"choosePath is a public helper function."}, "stop");
};
`);
  const env = {
    ...process.env,
    DEVATLAS_HOME: join(home, "config"),
    SARVAM_API_KEY: "synthetic-chat-key",
    SARVAM_MODEL: "deepseekv4.1-flash-1017",
    NODE_NO_WARNINGS: "1",
  };
  const chatChild = spawn(process.execPath, ["--import", mock, bin, "chat", project], {
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  chatChild.stdout.setEncoding("utf8");
  chatChild.stderr.setEncoding("utf8");
  chatChild.stdout.on("data", (d: string) => { stdout += d; });
  chatChild.stderr.on("data", (d: string) => { stderr += d; });
  chatChild.stdin.write("Explain choosePath\n/exit\n");
  chatChild.stdin.end();
  const [code] = await new Promise<[number | null, NodeJS.Signals | null]>((res) =>
    chatChild.once("close", (c, s) => res([c, s])));
  assert.equal(code, 0, stderr);
  assert.match(stdout, /choosePath is a public helper function\./);
  assert.match(stdout, /fn-choosepath-[a-z0-9-]+\s*\|\s*choosePath\s*\(Function\)\s*\|\s*fixture\.ts:1-1/);
});

test("devatlas enrich supports partial coverage, resumption, and stale invalidation on reanalysis", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-enrich-resume-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const project = join(home, "repo");
  await mkdir(project);
  await writeFile(join(project, "app.ts"), "export function alpha() { return 1; }\nexport function beta() { return alpha(); }\n");

  const baseEnv = {
    ...process.env,
    DEVATLAS_HOME: join(home, "config"),
    SARVAM_API_KEY: "",
    DEVATLAS_EMBEDDINGS: "0",
    NODE_NO_WARNINGS: "1",
  };
  await run(process.execPath, [bin, "analyze", project], { env: baseEnv, timeout: 20_000 });

  const sarvamMock = join(home, "enrich-mock.mjs");
  await writeFile(sarvamMock, `
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  const userMsg = JSON.parse(body.messages[1].content);
  return Response.json({
    id: "mock", model: body.model, created: 1, object: "chat.completion",
    choices: [{
      index: 0,
      finish_reason: "stop",
      message: {
        role: "assistant",
        content: JSON.stringify({
          summary: "Analyzed " + userMsg.node.name,
          findings: [],
          dependencies: [],
        }),
      },
    }],
  });
};
`);

  // Partial enrichment with request cap = 1
  const partialEnv = { ...baseEnv, SARVAM_API_KEY: "enrich-key", SARVAM_ENRICHMENT_MAX_REQUESTS: "1" };
  await run(process.execPath, ["--import", sarvamMock, bin, "enrich", project], { env: partialEnv, timeout: 20_000 });
  const partialStatus = await run(process.execPath, [bin, "status", project], { env: baseEnv, timeout: 20_000 });
  assert.match(partialStatus.stdout, /Enriched: partial \(1\/\d+ nodes/);

  // Resume enrichment cleanly without cap
  const fullEnv = { ...baseEnv, SARVAM_API_KEY: "enrich-key", SARVAM_ENRICHMENT_MAX_REQUESTS: "" };
  const resumed = await run(process.execPath, ["--import", sarvamMock, bin, "enrich", project], { env: fullEnv, timeout: 20_000 });
  assert.match(resumed.stderr, /Sarvam processed \d+\/\d+ nodes \(\d+ analyzed\)/);
  assert.doesNotMatch(resumed.stderr, /attempted/);
  const fullStatus = await run(process.execPath, [bin, "status", project], { env: baseEnv, timeout: 20_000 });
  assert.match(fullStatus.stdout, /✓ Enriched:/);

  // Reanalysis after code edit invalidates stale enrichment
  await writeFile(join(project, "app.ts"), "export function alpha() { return 1; }\nexport function beta() { return alpha(); }\nexport function gamma() { return beta(); }\n");
  const staleStatus = await run(process.execPath, [bin, "status", project], { env: baseEnv, timeout: 20_000 });
  assert.match(staleStatus.stdout, /Analyzed: stale/);
  assert.match(staleStatus.stdout, /Enriched: stale/);
  assert.doesNotMatch(staleStatus.stdout, /✓ (Analyzed|Enriched):/);
  await run(process.execPath, [bin, "analyze", project], { env: baseEnv, timeout: 20_000 });
  const postEditStatus = await inspectProjectStatus(project);
  assert.equal(postEditStatus.enriched.state, "missing");
});

test("analyzeRepository persists 384-dim embeddings into .devatlas/embeddings.json", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-cli-embed-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const project = join(home, "repo");
  await cp(repository, project, { recursive: true });
  const { graph, meta } = await analyzeRepository({
    target: project,
    home: join(home, "config"),
    enrich: false,
    signal: new AbortController().signal,
    embedder: async texts => texts.map((_, index) => Array.from({ length: 384 }, (__, dim) => (dim === index % 384 ? 1 : 0))),
  });
  assert.equal(graph.embeddings?.dims, 384);
  assert.equal(graph.embeddings?.model, "Xenova/bge-small-en-v1.5");
  assert.equal(Object.keys(graph.embeddings?.vectors ?? {}).length, graph.nodes.length);

  const status = await inspectProjectStatus(project);
  assert.equal(status.analyzed.graphId, meta.graphId);
  assert.equal(status.embedded.state, "complete");
  assert.equal(status.embedded.covered, graph.nodes.length);

  const storage = join(project, ".devatlas");
  const embeddingsPath = join(storage, "embeddings.json");
  const savedEmbeddings = JSON.parse(await readFile(embeddingsPath, "utf8"));
  const firstNode = graph.nodes[0]!;
  const firstVector = savedEmbeddings.vectors[firstNode.id];
  delete savedEmbeddings.vectors[firstNode.id];
  savedEmbeddings.vectors["foreign-node"] = firstVector;
  await writeFile(embeddingsPath, JSON.stringify(savedEmbeddings));
  const partial = await loadSavedProject(project);
  assert.equal(partial?.status.embedded.state, "partial");
  assert.equal(partial.status.embedded.covered, graph.nodes.length - 1);
  assert.equal(partial.graph.embeddings?.vectors["foreign-node"], undefined);

  const graphPath = join(storage, "graph.json");
  const savedGraph = JSON.parse(await readFile(graphPath, "utf8"));
  // A same-size legacy snapshot must still match its metadata's structural hash.
  delete savedGraph.graphId;
  savedGraph.nodes[0].name += " from a different snapshot";
  await writeFile(graphPath, JSON.stringify(savedGraph));
  assert.equal((await inspectProjectStatus(project)).analyzed.state, "missing");
  assert.equal(await loadSavedProject(project), null);
});

test("CLI analysis handles SIGTERM as an abort", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-sigterm-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const source = join(home, "source");
  await mkdir(source);
  await Promise.all(Array.from({ length: 300 }, (_, index) =>
    writeFile(join(source, `module-${index}.ts`), `export function module${index}() { return ${index}; }\n`)));
  const env = { ...process.env, DEVATLAS_HOME: join(home, "config"), SARVAM_API_KEY: "", NODE_NO_WARNINGS: "1" };
  const child = spawn(process.execPath, [bin, "analyze", source], { env, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  let ready!: () => void;
  const indexing = new Promise<void>((resolve) => { ready = resolve; });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
    if (stderr.includes("Analyzing ")) ready();
  });
  await indexing;
  child.kill("SIGTERM");
  const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve) =>
    child.once("close", (exitCode, exitSignal) => resolve([exitCode, exitSignal])));
  assert.equal(signal, null);
  assert.equal(code, 130);
});
