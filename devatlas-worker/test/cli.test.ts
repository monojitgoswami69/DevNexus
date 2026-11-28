import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { analyzeRepository } from "../src/cli/analyze";
import { GraphBrowser } from "../src/cli/tui";
import type { GraphData } from "../../shared/graph-types";

const bin = fileURLToPath(new URL("../bin/devatlas.mjs", import.meta.url));
const repository = fileURLToPath(new URL("../fixtures/express-app", import.meta.url));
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
  const cwdAnswer = await invoke(["chat", "What depends on listOrders?"]);
  assert.match(cwdAnswer.stdout, /GET \/v1\/orders/);
  assert.match(cwdAnswer.stdout, /Node: fn-listorders-/);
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
    assert.ok(payload.tools.some(tool => tool.function.name === "searchNodes"));
    assert.ok(payload.tools.some(tool => tool.function.name === "getGraphSummary"));
    assert.ok(payload.tools.some(tool => tool.function.name === "listNodesByType"));
    assert.ok(payload.tools.some(tool => tool.function.name === "findPath"));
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

test("TUI GraphBrowser supports back navigation stack, filter clearing, and neighborhood sorting", () => {
  const graph: GraphData = {
    nodes: [
      {
        id: "fn-a", name: "alpha", type: "Function", file_path: "a.ts", line_range: { start: 1, end: 5 },
        signature: "function alpha()", visibility: "public", complexity: 1, tested_by: [],
        direct_dependencies: [], direct_dependents: [], commit_history: [], ai_analysis: "",
      },
      {
        id: "fn-b", name: "beta", type: "Function", file_path: "b.ts", line_range: { start: 1, end: 5 },
        signature: "function beta()", visibility: "public", complexity: 1, tested_by: [],
        direct_dependencies: [], direct_dependents: [], commit_history: [], ai_analysis: "",
      },
    ],
    edges: [{ id: "e1", source: "fn-a", target: "fn-b", label: "CALLS" }],
  };
  const browser = new GraphBrowser(graph);
  browser.filterBy("search", "beta");
  assert.equal(browser.entries().length, 1);
  browser.open(browser.entries()[0]?.node);
  assert.equal(browser.view, "node");
  assert.equal(browser.node?.id, "fn-b");

  browser.neighborhood("upstream");
  assert.equal(browser.view, "upstream");
  assert.equal(browser.entries()[0]?.node.id, "fn-a");

  browser.open(browser.entries()[0]?.node);
  assert.equal(browser.view, "node");
  assert.equal(browser.node?.id, "fn-a");

  browser.back();
  assert.equal(browser.view, "upstream");
  assert.equal(browser.node?.id, "fn-b");

  browser.back();
  assert.equal(browser.view, "node");
  assert.equal(browser.node?.id, "fn-b");

  browser.back();
  assert.equal(browser.view, "browse");
  browser.clearFilters();
  assert.equal(browser.entries().length, 2);
});

test("devatlas tui command mode navigates, chats, highlights, and quits cleanly", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-tui-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { ...process.env, DEVATLAS_HOME: home, SARVAM_API_KEY: "", NODE_NO_WARNINGS: "1" };
  const child = spawn(process.execPath, [bin, "tui"], { cwd: repository, env, stdio: ["pipe", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { stdout += chunk; });
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  child.stdin.write([
    "search listOrders",
    "open 1",
    "upstream",
    "back",
    "chat Give me an architectural overview",
    "chat What depends on listOrders?",
    "highlight",
    "quit",
    "",
  ].join("\n"));
  child.stdin.end();
  const [code] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve) =>
    child.once("close", (exitCode, exitSignal) => resolve([exitCode, exitSignal])));
  assert.equal(code, 0, stderr);
  assert.match(stderr, /express-app/);
  assert.match(stdout, /Search: listorders/i);
  assert.match(stdout, /\[Function\] listOrders/);
  assert.match(stdout, /Upstream · listOrders/);
  assert.match(stdout, /This repository graph has \*\*\d+ nodes\*\*/);
  assert.match(stdout, /Use highlight to open the referenced node\./);
  assert.match(stdout, /GET \/v1\/orders/);
});

test("analyzeRepository attaches 384-dim embeddings for TUI/CLI RAG", async t => {
  const home = await mkdtemp(join(tmpdir(), "devatlas-cli-embed-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const { graph } = await analyzeRepository({
    target: repository,
    home,
    enrich: false,
    signal: new AbortController().signal,
    embedder: async texts => texts.map((_, index) => Array.from({ length: 384 }, (__, dim) => (dim === index % 384 ? 1 : 0))),
  });
  assert.equal(graph.embeddings?.dims, 384);
  assert.equal(graph.embeddings?.model, "Xenova/bge-small-en-v1.5");
  assert.equal(Object.keys(graph.embeddings?.vectors ?? {}).length, graph.nodes.length);
});
