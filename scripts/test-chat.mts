import assert from "node:assert/strict";
import type { SarvamAI } from "sarvamai";
import { getDemoGraphData } from "../lib/graphStore";
import { executeTool, processQuery, resolveNodes } from "../lib/chatEngine";
import { readWorkspaceParams } from "../app/explorer/_hooks/workspaceParams";

const graph = getDemoGraphData();

function relationResult(result: Awaited<ReturnType<typeof processQuery>>, name: string): unknown[] {
  const call = result.toolCalls.find((candidate) => candidate.name === name);
  assert.ok(call, `expected ${name} tool call`);
  assert.ok(Array.isArray(call.result), `${name} should return an array`);
  return call.result as unknown[];
}

function names(items: unknown[]): string[] {
  return items.flatMap((item) => {
    if (!item || typeof item !== "object" || !("name" in item)) return [];
    const name = (item as { name?: unknown }).name;
    return typeof name === "string" ? [name] : [];
  });
}

const dependencyQuery = await processQuery(
  "What does updatePreferences depend on?",
  [],
  graph,
  { localOnly: true },
);
assert.equal(dependencyQuery.highlightedNodeId, "fn-12");
assert.deepEqual(dependencyQuery.resolvedNodes.map((node) => node.name), ["updatePreferences"]);
assert.ok(names(relationResult(dependencyQuery, "getDependencies")).includes("publishDomainEvent"));

const dependentQuery = await processQuery(
  "What depends on updatePreferences?",
  [],
  graph,
  { localOnly: true },
);
assert.equal(dependentQuery.highlightedNodeId, "fn-12");
assert.ok(names(relationResult(dependentQuery, "getDependents")).includes("PATCH /v1/profile/preferences"));
assert.equal(dependentQuery.toolCalls.some((call) => call.name === "getDependencies"), false);
assert.match(dependentQuery.answer, /PATCH \/v1\/profile\/preferences.*→.*updatePreferences/);
assert.ok(relationResult(dependentQuery, "getDependents").every(item =>
  !["CONTAINS", "PART_OF", "AUTHORED", "DOCUMENTS", "GOVERNS"]
    .includes((item as { relationship: string }).relationship),
));

const callerQuery = await processQuery(
  "Who calls updatePreferences?",
  [],
  graph,
  { localOnly: true },
);
assert.ok(names(relationResult(callerQuery, "getCallers")).includes("profile-service"));
assert.equal(callerQuery.toolCalls.some((call) => call.name === "getDependents"), false);

const functionNode = graph.nodes.find((node) => node.type === "Function");
assert.ok(functionNode, "demo graph should include a function node");
const isolatedFunctionGraph = {
  nodes: [{ ...functionNode, ai_analysis: "", direct_dependencies: [], direct_dependents: [] }],
  edges: [],
};
const unknownFunctionQuery = await processQuery(
  "Which function handles frobnicator?",
  [],
  isolatedFunctionGraph,
  { localOnly: true },
);
assert.deepEqual(unknownFunctionQuery.resolvedNodes, [], "a type phrase alone must not match a node");
assert.equal(unknownFunctionQuery.highlightedNodeId, null);
assert.match(unknownFunctionQuery.answer, /couldn't match/i);

const ambiguousGraph = {
  nodes: [
    { ...functionNode, id: "fn-billing-a", name: "chargeInvoice", ai_analysis: "billing", direct_dependencies: [], direct_dependents: [] },
    { ...functionNode, id: "fn-billing-b", name: "refundInvoice", ai_analysis: "billing", direct_dependencies: [], direct_dependents: [] },
  ],
  edges: [],
};
const ambiguousQuery = await processQuery(
  "Which function handles billing?",
  [],
  ambiguousGraph,
  { localOnly: true },
);
assert.equal(ambiguousQuery.resolvedNodes.length, 2);
assert.equal(ambiguousQuery.highlightedNodeId, null, "ambiguous matches must not select an arbitrary node");
assert.match(ambiguousQuery.answer, /multiple possible matches/i);

const workspaceA = readWorkspaceParams(new URLSearchParams("index=index-a"));
const workspaceB = readWorkspaceParams(new URLSearchParams("index=index-b"));
assert.equal(workspaceA.indexId, "index-a");
assert.equal(workspaceB.indexId, "index-b");
assert.notEqual(workspaceA.key, workspaceB.key, "client navigation to another index must produce a new workspace identity");
assert.equal(readWorkspaceParams(new URLSearchParams("demo=1")).demoRequested, true);

const summaryTool = executeTool("getGraphSummary", {}, graph) as { totalNodes: number; nodesByType: Record<string, number> };
assert.equal(summaryTool.totalNodes, graph.nodes.length);
assert.ok(summaryTool.nodesByType.Function > 0);
const listEndpoints = executeTool("listNodesByType", { type: "APIEndpoint", limit: 5 }, graph) as unknown[];
assert.ok(listEndpoints.length > 0 && listEndpoints.length <= 5);
const searchResult = executeTool("searchNodes", { query: "updatePreferences", limit: 3 }, graph) as { id: string }[];
assert.equal(searchResult[0]?.id, "fn-12");
const pathResult = executeTool("findPath", { fromId: "fn-12", toId: "fn-12" }, graph) as { found: boolean; hops: number };
assert.equal(pathResult.found, true);
assert.equal(pathResult.hops, 0);

const semanticVector = Array.from({ length: 384 }, (_, i) => (i === 0 ? 1 : 0));
const semanticGraph = {
  ...graph,
  embeddings: {
    model: "Xenova/bge-small-en-v1.5",
    dims: 384,
    vectors: Object.fromEntries(graph.nodes.map((n) => [
      n.id,
      Array.from({ length: 384 }, (_, i) => (n.id === "fn-12" ? (i === 0 ? 1 : 0) : (i === 1 ? 1 : 0))),
    ])),
  },
};
const semanticResolved = await resolveNodes("completely unrelated conceptual phrasing", semanticGraph, { queryVector: semanticVector });
assert.equal(semanticResolved[0]?.id, "fn-12");

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.SARVAM_API_KEY;
const originalSarvamModel = process.env.SARVAM_MODEL;

function completion(message: Record<string, unknown>) {
  return Response.json({
    id: "chat-test",
    object: "chat.completion",
    created: 1,
    model: "deepseekv4.1-flash-1017",
    choices: [{
      index: 0,
      finish_reason: message.tool_calls ? "tool_calls" : "stop",
      message: { role: "assistant", ...message },
    }],
  });
}

function functionCall(id: string, name: string, args: Record<string, unknown>) {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function mockSarvam(respond: (request: SarvamAI.CreateChatCompletionV2Request, turn: number) => Response) {
  let turn = 0;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    assert.equal(request.url, "https://api.sarvam.ai/v2/chat/completions");
    assert.equal(request.headers.get("api-subscription-key"), "test-chat-key");
    const body = await request.json() as SarvamAI.CreateChatCompletionV2Request;
    assert.equal(body.model, "deepseekv4.1-flash-1017");
    assert.equal(body.reasoning_effort, "none");
    assert.equal(body.max_tokens, 1200);
    return respond(body, ++turn);
  };
}

process.env.SARVAM_API_KEY = "test-chat-key";
try {
  mockSarvam(() => completion({ content: "This is the provider's answer." }));
  const textOnlyAnswer = await processQuery("updatePreferences", [], graph);
  assert.equal(textOnlyAnswer.answer, "This is the provider's answer.");
  assert.equal(textOnlyAnswer.resolvedNodes.length, 1);
  assert.equal(textOnlyAnswer.highlightedNodeId, "fn-12", "single resolved node should be highlighted if the model omits the tool");

  const selected = graph.nodes.find((node) => node.id === "fn-12");
  assert.ok(selected?.type === "Function");
  const sensitiveNode = {
    ...selected,
    signature: "private-declaration-sentinel",
    raw_source: "private-source-sentinel",
    source: "private-source-sentinel",
    metadata: { ai_analysis: {
      summary: "Preference updates",
      findings: [{ finding: "Updates preferences", evidence: { path: "preferences.ts", line: 1, quote: "private-evidence-sentinel" } }],
      dependencies: [],
    } },
  };
  const privateGraph = { ...graph, nodes: graph.nodes.map((node) => node.id === selected.id ? sensitiveNode : node) };
  const proposed = {
    change_summary: "Remove preference updates",
    removed_node_ids: [selected.id],
    added_or_modified_nodes: [],
    impacted_node_ids: [],
  };
  const calls = [
    functionCall("call-node", "getNode", { id: selected.id }),
    functionCall("call-impact", "getDependents", { id: selected.id }),
    functionCall("call-highlight", "highlightNode", { id: selected.id }),
    functionCall("call-change", "predictGraphChangelog", proposed),
  ];
  mockSarvam((body, turn) => {
    assert.equal(body.tool_choice, "auto");
    assert.ok(body.tools?.some((tool) => tool.type === "function" && tool.function.name === "getNode"));
    if (turn === 1) {
      assert.deepEqual(body.messages.map((message) => message.role), ["system", "user", "assistant", "user"]);
      assert.match(JSON.stringify(body.messages.at(-1)), /fn-12/);
      return completion({ content: null, reasoning_content: "private-reasoning-sentinel", tool_calls: calls });
    }
    assert.equal(turn, 2);
    assert.deepEqual(body.messages.slice(4).map((message) => message.role), ["assistant", "tool", "tool", "tool", "tool"]);
    assert.deepEqual(body.messages[4], { role: "assistant", tool_calls: calls });
    const serialized = JSON.stringify(body.messages);
    assert.doesNotMatch(serialized, /private-(?:source|declaration|evidence|reasoning)-sentinel/);
    assert.match(serialized, /PATCH \/v1\/profile\/preferences/);
    const nodeReply = body.messages[5];
    assert.ok(nodeReply && "tool_call_id" in nodeReply);
    assert.equal(nodeReply.tool_call_id, "call-node");
    assert.equal(JSON.parse(nodeReply.content).result.id, selected.id);
    assert.equal(JSON.parse(nodeReply.content).result.file_path, selected.file_path);
    assert.deepEqual(body.messages.slice(5).map((message) => "tool_call_id" in message && message.tool_call_id), calls.map((call) => call.id));
    return completion({ content: "The preferences endpoint depends on this function." });
  });
  const groundedAnswer = await processQuery(
    "What if I remove updatePreferences?",
    [{ role: "user", text: "Look at preferences" }, { role: "bot", text: "Which change are you considering?" }],
    privateGraph,
  );
  assert.match(groundedAnswer.answer, /^The preferences endpoint/);
  assert.equal(groundedAnswer.highlightedNodeId, selected.id);
  assert.deepEqual(groundedAnswer.predictedChangelog, proposed);

  mockSarvam((_, turn) => turn === 1
    ? completion({ tool_calls: [functionCall("call-missing", "highlightNode", { id: "missing-node" })] })
    : completion({ content: "The provider answered but selected an invalid node." }));
  const invalidHighlightAnswer = await processQuery("updatePreferences", [], graph);
  assert.match(invalidHighlightAnswer.answer, /^The provider answered/);
  assert.equal(invalidHighlightAnswer.highlightedNodeId, null, "do not replace an explicit invalid highlight with a guessed node");

  mockSarvam((body, turn) => {
    if (turn === 1) {
      return completion({
        tool_calls: [
          functionCall("call-proto-toString", "getCallers", { id: "toString" }),
          functionCall("call-proto-ctor", "getCallers", { id: "constructor" }),
        ],
      });
    }
    const replies = body.messages.slice(-2);
    for (const reply of replies) {
      assert.ok("tool_call_id" in reply);
      assert.match(JSON.parse(reply.content).result.error, /not found/i);
    }
    return completion({ content: "Handled unknown prototype node IDs safely." });
  });
  const protoKeyAnswer = await processQuery("updatePreferences", [], graph);
  assert.equal(protoKeyAnswer.answer, "Handled unknown prototype node IDs safely.");

  process.env.SARVAM_MODEL = "kimi-k3.1-pro";
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const body = await request.json() as SarvamAI.CreateChatCompletionV2Request;
    assert.equal(body.model, "kimi-k3.1-pro");
    assert.equal(body.reasoning_effort, "low");
    return completion({ content: "Configured model override used." });
  };
  const customModelAnswer = await processQuery("updatePreferences", [], graph);
  assert.equal(customModelAnswer.answer, "Configured model override used.");
  delete process.env.SARVAM_MODEL;

  mockSarvam(() => completion({
    content: "Summary of updatePreferences.\n<｜DSML｜ calls>\n<｜DSML｜ invoke name=\"highlightNode\">{\"id\":\"fn-12\"}</｜DSML｜ invoke>",
  }));
  const dsmlStripped = await processQuery("updatePreferences", [], graph);
  assert.equal(dsmlStripped.answer, "Summary of updatePreferences.");
  assert.doesNotMatch(dsmlStripped.answer, /DSML/);

  mockSarvam((body, turn) => {
    assert.ok(turn <= 4);
    assert.equal(body.tool_choice, turn < 4 ? "auto" : "none");
    return turn < 4 ? completion({ tool_calls: [functionCall(`call-${turn}`, "getNode", { id: selected.id })] })
      : completion({ content: "This is the bounded final answer." });
  });
  const boundedAnswer = await processQuery("updatePreferences", [], graph);
  assert.equal(boundedAnswer.answer, "This is the bounded final answer.");
  assert.equal(boundedAnswer.toolCalls.length, 3);

  let requestsDuringOutage = 0;
  mockSarvam(() => {
    requestsDuringOutage += 1;
    return Response.json({ error: "service unavailable" }, { status: 503 });
  });
  const outageAnswer = await processQuery("What depends on updatePreferences?", [], graph);
  assert.equal(requestsDuringOutage, 1);
  assert.match(outageAnswer.answer, /PATCH \/v1\/profile\/preferences.*→.*updatePreferences/);
  assert.ok(outageAnswer.toolCalls.some((call) => call.name === "localGraphFallback"));

  let requestsDuringLocalMode = 0;
  globalThis.fetch = async () => {
    requestsDuringLocalMode += 1;
    return Response.json({ error: "unexpected provider call" }, { status: 500 });
  };
  for (const options of [{ localOnly: true }, {}]) {
    if (!options.localOnly) delete process.env.SARVAM_API_KEY;
    const localAnswer = await processQuery("updatePreferences", [], graph, options);
    assert.equal(localAnswer.highlightedNodeId, selected.id);
    assert.ok(localAnswer.toolCalls.some((call) => call.name === "localGraphFallback"));
  }
  assert.equal(requestsDuringLocalMode, 0, "local answers must not contact Sarvam");
} finally {
  globalThis.fetch = originalFetch;
  if (originalApiKey === undefined) delete process.env.SARVAM_API_KEY;
  else process.env.SARVAM_API_KEY = originalApiKey;
  if (originalSarvamModel === undefined) delete process.env.SARVAM_MODEL;
  else process.env.SARVAM_MODEL = originalSarvamModel;
}

console.log("Chat checks passed: graph direction, node resolution, Sarvam tool calls, source privacy, and local fallback.");
