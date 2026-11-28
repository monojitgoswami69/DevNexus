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

const blastLocal = await processQuery("What is the blast radius of updatePreferences?", [], graph, { localOnly: true });
assert.equal(blastLocal.blastRadius?.target_id, "fn-12");
assert.ok((blastLocal.blastRadius?.total_impacted ?? 0) > 0);
assert.ok(blastLocal.blastRadius?.impacted_endpoints.some((ep) => ep.name === "PATCH /v1/profile/preferences"));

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
  const expectedDeps = executeTool("getDependents", { id: selected.id }, privateGraph) as { id: string }[];
  assert.deepEqual(groundedAnswer.predictedChangelog, {
    ...proposed,
    impacted_node_ids: expectedDeps.map((dep) => dep.id),
  });

  // Compacted graphs (empty node.direct_dependencies / node.direct_dependents, edges[] only)
  // must yield identical callers, callees, blast radius, summary hubs, and changelog reconciliation.
  const compactedGraph = {
    nodes: graph.nodes.map((node) => ({
      ...node,
      direct_dependencies: [],
      direct_dependents: [],
    })),
    edges: graph.edges,
  };
  const fullBlast = executeTool("analyzeBlastRadius", { id: selected.id }, graph) as {
    total_impacted: number;
    direct_count: number;
    severity: string;
    blastRadius: { impacted_node_ids: string[]; hop_by_node_id: Record<string, number> };
  };
  const compactBlast = executeTool("analyzeBlastRadius", { id: selected.id }, compactedGraph) as typeof fullBlast;
  assert.equal(compactBlast.total_impacted, fullBlast.total_impacted);
  assert.equal(compactBlast.direct_count, fullBlast.direct_count);
  assert.equal(compactBlast.severity, fullBlast.severity);
  assert.ok(compactBlast.blastRadius.impacted_node_ids.length > 0);
  assert.deepEqual(compactBlast.blastRadius.impacted_node_ids, fullBlast.blastRadius.impacted_node_ids);
  assert.deepEqual(compactBlast.blastRadius.hop_by_node_id, fullBlast.blastRadius.hop_by_node_id);
  const compactNode = executeTool("getNode", { id: selected.id }, compactedGraph) as typeof selected;
  assert.equal(compactNode.direct_dependents.length, selected.direct_dependents.length);
  assert.equal(compactNode.direct_dependencies.length, selected.direct_dependencies.length);
  assert.deepEqual(
    executeTool("getCallers", { id: selected.id }, compactedGraph),
    executeTool("getCallers", { id: selected.id }, graph),
  );
  assert.deepEqual(
    executeTool("getGraphSummary", {}, compactedGraph),
    executeTool("getGraphSummary", {}, graph),
  );
  const compactReconciled = executeTool("predictGraphChangelog", {
    change_summary: "Remove updatePreferences",
    removed_node_ids: [selected.id],
    added_or_modified_nodes: [],
    impacted_node_ids: [],
  }, compactedGraph) as { impacted_count: number; impacted_nodes: { id: string }[] };
  assert.equal(compactReconciled.impacted_count, fullBlast.total_impacted);
  assert.deepEqual(
    compactReconciled.impacted_nodes.map((n) => n.id).sort(),
    [...fullBlast.blastRadius.impacted_node_ids].sort(),
  );

  // Unknown removed_node_ids with no valid changes must be rejected; overlapping removed+modified IDs deduplicated;
  // CONTAINS/structural edges must NOT leak into blast radius or upstream impact.
  const unknownChangelog = executeTool("predictGraphChangelog", {
    change_summary: "Invalid removal",
    removed_node_ids: ["does-not-exist"],
    added_or_modified_nodes: [],
    impacted_node_ids: [],
  }, graph) as { error?: string };
  assert.match(unknownChangelog.error ?? "", /Unknown node IDs/i);

  const syntheticGraph = {
    nodes: [
      { id: "file-a", name: "a.ts", type: "File" as const, file_path: "src/a.ts", ai_analysis: "", direct_dependencies: [], direct_dependents: [], commit_history: [], tested_by: [] },
      { id: "fn-a", name: "fnA", type: "Function" as const, file_path: "src/a.ts", ai_analysis: "", direct_dependencies: [], direct_dependents: [], commit_history: [], tested_by: [] },
      { id: "fn-b", name: "fnB", type: "Function" as const, file_path: "src/b.ts", ai_analysis: "", direct_dependencies: [], direct_dependents: [], commit_history: [], tested_by: [] },
      { id: "ep-c", name: "GET /items", type: "APIEndpoint" as const, file_path: "src/c.ts", ai_analysis: "", direct_dependencies: [], direct_dependents: [], commit_history: [], tested_by: [] },
    ],
    edges: [
      { id: "e-contains", source: "file-a", target: "fn-a", label: "CONTAINS" as const },
      { id: "e-b-a", source: "fn-b", target: "fn-a", label: "CALLS" as const },
      { id: "e-c-b", source: "ep-c", target: "fn-b", label: "HANDLED_BY" as const },
    ],
  };
  const synthBlast = executeTool("analyzeBlastRadius", { id: "fn-a" }, syntheticGraph) as {
    total_impacted: number;
    direct_count: number;
    blastRadius: { impacted_node_ids: string[]; hop_by_node_id: Record<string, number> };
  };
  assert.equal(synthBlast.direct_count, 1);
  assert.equal(synthBlast.total_impacted, 2);
  assert.deepEqual(synthBlast.blastRadius.impacted_node_ids.sort(), ["ep-c", "fn-b"]);
  assert.equal(synthBlast.blastRadius.hop_by_node_id["file-a"], undefined, "CONTAINS edges must not enter blast radius");
  const synthChange = executeTool("predictGraphChangelog", {
    change_summary: "Remove fnA",
    removed_node_ids: ["fn-a", "ghost-id"],
    added_or_modified_nodes: [{ id: "fn-a", name: "fnA", type: "Function", action: "modified" }],
    impacted_node_ids: ["file-a"],
  }, syntheticGraph) as {
    removed_nodes_count: number;
    removed_nodes: { id: string; name: string }[];
    added_or_modified_count: number;
    impacted_count: number;
    severed_edges_count: number;
    impacted_nodes: { id: string }[];
  };
  assert.equal(synthChange.removed_nodes_count, 1);
  assert.equal(synthChange.removed_nodes.length, 1);
  assert.equal(synthChange.added_or_modified_count, 0, "removed node ID must not also appear in added_or_modified");
  assert.equal(synthChange.impacted_count, 2);
  assert.equal(synthChange.severed_edges_count, 1, "CONTAINS edge must not count toward severed operational edges");
  assert.deepEqual(synthChange.impacted_nodes.map((n) => n.id).sort(), ["ep-c", "fn-b"]);

  // Add node + add edge (no removals) should register added nodes/edges cleanly and mark existing source caller impacted.
  const addNodeAndEdge = executeTool("predictGraphChangelog", {
    change_summary: "Add CacheService and wire fnB to it",
    removed_node_ids: [],
    added_or_modified_nodes: [{ id: "srv-cache", name: "CacheService", type: "Service", action: "added" }],
    edge_changes: [{ source: "fn-b", target: "srv-cache", label: "USES", action: "added" }],
    impacted_node_ids: [],
  }, syntheticGraph) as {
    added_nodes_count: number;
    added_edges_count: number;
    impacted_nodes: { id: string }[];
    introduced_cycles: string[][];
  };
  assert.equal(addNodeAndEdge.added_nodes_count, 1);
  assert.equal(addNodeAndEdge.added_edges_count, 1);
  assert.deepEqual(addNodeAndEdge.impacted_nodes.map((n) => n.id), ["fn-b"]);
  assert.equal(addNodeAndEdge.introduced_cycles.length, 0);

  // Removing an edge severs only that edge and impacts source + source's upstream callers.
  const removeEdgeOnly = executeTool("predictGraphChangelog", {
    change_summary: "Decouple fnB from fnA",
    removed_node_ids: [],
    added_or_modified_nodes: [],
    edge_changes: [{ source: "fn-b", target: "fn-a", label: "CALLS", action: "removed" }],
    impacted_node_ids: [],
  }, syntheticGraph) as {
    removed_edges_count: number;
    severed_edges_count: number;
    impacted_nodes: { id: string }[];
  };
  assert.equal(removeEdgeOnly.removed_edges_count, 1);
  assert.equal(removeEdgeOnly.severed_edges_count, 1);
  assert.deepEqual(removeEdgeOnly.impacted_nodes.map((n) => n.id).sort(), ["ep-c", "fn-b"]);

  // Adding a back-edge fnA -> ep-c detects the newly introduced cycle [fnA, ep-c, fnB, fnA].
  const cyclicAdd = executeTool("predictGraphChangelog", {
    change_summary: "Create cycle back to entrypoint",
    removed_node_ids: [],
    added_or_modified_nodes: [],
    edge_changes: [{ source: "fn-a", target: "ep-c", label: "CALLS", action: "added" }],
    impacted_node_ids: [],
  }, syntheticGraph) as {
    introduced_cycles: string[][];
    changelog: { introduced_cycles?: string[][] };
  };
  assert.equal(cyclicAdd.introduced_cycles.length, 1);
  assert.equal(cyclicAdd.changelog.introduced_cycles?.length, 1);

  // Splitting fnA -> [fnA1, fnA2] removes fnA, adds both children, and propagates upstream impact.
  const splitRes = executeTool("predictGraphChangelog", {
    change_summary: "Split fnA into two helpers",
    removed_node_ids: [],
    added_or_modified_nodes: [],
    split_nodes: [{
      source_id: "fn-a",
      into: [
        { id: "fn-a1", name: "fnA1", type: "Function" },
        { id: "fn-a2", name: "fnA2", type: "Function" },
      ],
      keep_source: false,
    }],
    impacted_node_ids: [],
  }, syntheticGraph) as {
    removed_nodes_count: number;
    added_nodes_count: number;
    split_count: number;
    impacted_nodes: { id: string }[];
  };
  assert.equal(splitRes.split_count, 1);
  assert.equal(splitRes.removed_nodes_count, 1);
  assert.equal(splitRes.added_nodes_count, 2);
  assert.deepEqual(splitRes.impacted_nodes.map((n) => n.id).sort(), ["ep-c", "fn-b"]);

  // Merging [fnA, fnB] -> fnMerged removes both, adds fnMerged, and rewires surviving external incoming edge ep-c -> fnMerged.
  const mergeRes = executeTool("predictGraphChangelog", {
    change_summary: "Merge fnA and fnB",
    removed_node_ids: [],
    added_or_modified_nodes: [],
    merged_nodes: [{
      source_ids: ["fn-a", "fn-b"],
      into: { id: "fn-ab", name: "fnMerged", type: "Function" },
    }],
    impacted_node_ids: [],
  }, syntheticGraph) as {
    merged_count: number;
    removed_nodes_count: number;
    added_nodes_count: number;
    added_edges_count: number;
    impacted_nodes: { id: string }[];
    changelog: { edge_changes?: { source: string; target: string; action: string }[] };
  };
  assert.equal(mergeRes.merged_count, 1);
  assert.equal(mergeRes.removed_nodes_count, 2);
  assert.equal(mergeRes.added_nodes_count, 1);
  assert.equal(mergeRes.added_edges_count, 1);
  assert.deepEqual(mergeRes.impacted_nodes.map((n) => n.id), ["ep-c"]);
  assert.equal(mergeRes.changelog.edge_changes?.[0]?.source, "ep-c");
  assert.equal(mergeRes.changelog.edge_changes?.[0]?.target, "fn-ab");

  // Strict schema response_format on tool_choice: 'none' & metric-mismatch schema recovery pass.
  mockSarvam((body, turn) => {
    if (body.tools) {
      assert.ok(body.tools.every((tool) => (tool.function as { strict?: boolean }).strict === true), "every tool schema must set strict: true");
    }
    if (turn === 1) {
      return completion({ tool_calls: [functionCall("call-blast", "analyzeBlastRadius", { id: selected.id, change_type: null, maxHops: null })] });
    }
    if (turn === 2) {
      return completion({ content: "There are 999 impacted nodes." });
    }
    assert.equal(turn, 3);
    assert.equal(body.tool_choice, "none");
    assert.equal(body.response_format?.type, "json_schema");
    assert.equal(body.response_format.json_schema.strict, true);
    return completion({
      content: JSON.stringify({
        answer: `Verified blast radius: ${fullBlast.total_impacted} total impacted nodes.`,
        highlighted_node_id: selected.id,
        cited_node_ids: [selected.id],
      }),
    });
  });
  const recoveredSchemaAnswer = await processQuery("What is the blast radius of updatePreferences?", [], graph);
  assert.equal(recoveredSchemaAnswer.answer, `Verified blast radius: ${fullBlast.total_impacted} total impacted nodes.`);
  assert.equal(recoveredSchemaAnswer.highlightedNodeId, selected.id);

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
