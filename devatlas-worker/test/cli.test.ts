import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const bin = fileURLToPath(new URL("../bin/devatlas.mjs", import.meta.url));
const repository = fileURLToPath(new URL("../../DevGraph_AI-backend/fixtures/express-app", import.meta.url));
const run = promisify(execFile);

test("CLI indexes a local directory, exports the canonical graph, and answers a graph query without an account", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-cli-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { ...process.env, DEVATLAS_HOME: home, SARVAM_API_KEY: "", NODE_NO_WARNINGS: "1" };
  const invoke = (args: string[]) => run(process.execPath, [bin, ...args], { cwd: repository, env, timeout: 20_000 });
  const output = join(home, "snapshot.json");
  const { stdout } = await invoke(["analyze", ".", "--json", "--out", output]);
  assert.equal(await readFile(output, "utf8"), stdout);
  const graph = JSON.parse(stdout);
  assert.equal(graph.summary.total_components, graph.nodes.length);
  assert.ok(graph.nodes.some((node: { name: string }) => node.name === "GET /v1/orders"));
  assert.ok(graph.edges.some((edge: { label: string }) => edge.label === "HANDLES"));
  await assert.rejects(invoke(["analyze", ".", "--out", output]), /EEXIST/);
  const answer = await invoke(["chat", ".", "What depends on listOrders?"]);
  assert.match(answer.stdout, /GET \/v1\/orders/);
  assert.match(answer.stdout, /Node: fn-listorders-/);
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
    if (stderr.includes("Indexing ")) ready();
  });
  await indexing;
  child.kill("SIGTERM");
  const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve) =>
    child.once("close", (exitCode, exitSignal) => resolve([exitCode, exitSignal])));
  assert.equal(signal, null);
  assert.equal(code, 130);
});

test("model-backed terminal chat calls graph tools and leaves source text off the wire", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-chat-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const sourceMarker = "private-source-marker-only-in-function-body";
  await writeFile(join(home, "fixture.ts"), `export function choosePath() { return "${sourceMarker}"; }\n`);
  const mock = join(home, "sarvam-mock.mjs");
  await writeFile(mock, `
import assert from "node:assert/strict";
let nodeId;
const model = "deepseekv4.1-flash-1017";
globalThis.fetch = async (url, request) => {
  const payload = JSON.parse(request.body);
  assert.equal(String(url), "https://api.sarvam.ai/v2/chat/completions");
  assert.equal(new Headers(request.headers).get("api-subscription-key"), "synthetic-chat-key");
  assert.equal(payload.model, model);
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
    assert.ok(payload.tools.some(tool => tool.function.name === "getNode"));
    nodeId = /fn-choosepath-[a-z0-9-]+/.exec(request.body)?.[0];
    assert.ok(nodeId);
    return output("getNode", "find-node");
  }
  assert.equal(JSON.parse(responses[0].content).result.name, "choosePath");
  assert.equal(responses[0].tool_call_id, "find-node");
  if (responses.length === 1) return output("highlightNode", "show-node");
  assert.equal(JSON.parse(responses[1].content).result.highlighted, true);
  assert.equal(responses[1].tool_call_id, "show-node");
  return result({content:"choosePath is the requested function."}, "stop");
};

`);
  const env = {
    ...process.env, DEVATLAS_HOME: join(home, "config"), SARVAM_API_KEY: "synthetic-chat-key",
    SARVAM_MODEL: "deepseekv4.1-flash-1017", NODE_NO_WARNINGS: "1",
  };
  const { stdout } = await run(process.execPath, [
    "--import", mock, bin, "chat", home, "Explain choosePath and highlight it.",
  ], { env, timeout: 20_000 });
  assert.match(stdout, /choosePath is the requested function\./);
  assert.match(stdout, /Node: fn-choosepath-/);
});
