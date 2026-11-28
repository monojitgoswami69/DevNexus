import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { assertSchemaConformance, runStage3 } from "../../DevGraph_AI-backend/src/lib/pipeline/stage3-verify";
import type { WorkingNode } from "../../DevGraph_AI-backend/src/lib/pipeline/types";
import type { BaseGraphNode, NodeRelation, StrictGraphNode } from "../../DevGraph_AI-backend/src/lib/types";

const { parseGraphData } = createRequire(import.meta.url)("../../lib/graphValidation") as typeof import("../../lib/graphValidation");

const path = "src/app.ts";
const files = { [path]: "hello();\nworld();\n" };

function base(id: string): Omit<BaseGraphNode, "type"> {
  return {
    id, name: id, file_path: path, line_range: { start: 1, end: 1 },
    ai_analysis: "", commit_history: [], direct_dependencies: [], direct_dependents: [],
  };
}

function fn(id: string): Extract<StrictGraphNode, { type: "Function" }> {
  return { ...base(id), type: "Function", signature: id, visibility: "public", complexity: 1, tested_by: [] };
}

function endpoint(id: string, method: "GET" | "UNSPECIFIED" = "GET"): Extract<StrictGraphNode, { type: "APIEndpoint" }> {
  return { ...base(id), type: "APIEndpoint", method, path: "/" + id };
}

function relation(node: StrictGraphNode, relationship: string): NodeRelation {
  return { id: node.id, type: node.type, name: node.name, relationship };
}

function verify(nodes: StrictGraphNode[], knownPaths?: ReadonlySet<string>) {
  const input: WorkingNode[] = nodes.map(node => ({
    node, sourceFile: node.file_path, framework: "unknown", sourceExcerpt: "",
  }));
  return runStage3(input, files, knownPaths);
}

test("verification deduplicates edges, reconstructs mirrors, and removes inbound-only records", () => {
  const caller = fn("caller");
  const callee = fn("callee");
  const unrelated = fn("unrelated");
  const missing = fn("missing");
  caller.direct_dependencies.push(
    { ...relation(callee, "CALLS"), name: "stale name", type: "Class" },
    relation(callee, "CALLS"),
    relation(caller, "CALLS"),
    relation(missing, "CALLS"),
    relation(callee, "IMPORTS"),
    relation(callee, "NOT_A_GRAPH_LABEL"),
  );
  callee.direct_dependents.push(
    relation(caller, "CALLS"),
    relation(caller, "CALLS"),
    relation(unrelated, "CALLS"),
  );

  const result = verify([caller, callee, unrelated, fn("callee")]);
  assert.deepEqual(result.nodes.map(({ node }) => node.id), ["caller", "callee", "unrelated"]);
  assert.deepEqual(caller.direct_dependencies, [relation(callee, "CALLS"), relation(callee, "IMPORTS")]);
  assert.deepEqual(callee.direct_dependents, [relation(caller, "CALLS"), relation(caller, "IMPORTS")]);
  assert.equal(result.report.counts.DUPLICATE_NODE_ID, 1);
  assert.equal(result.report.counts.DUPLICATE_EDGE, 2);
  assert.equal(result.report.counts.SELF_EDGE, 1);
  assert.equal(result.report.counts.DANGLING_EDGE, 1);
  assert.equal(result.report.counts.INVALID_EDGE_LABEL, 1);
  assert.equal(result.report.counts.STALE_EDGE_METADATA, 1);
  assert.ok(result.report.issues.some(issue => issue.code === "ASYMMETRIC_EDGE" && issue.nodeId === "callee"));
  assert.ok(result.report.issues.some(issue => issue.code === "ASYMMETRIC_EDGE" && issue.nodeId === "caller"));
  assert.deepEqual(assertSchemaConformance(result.nodes.map(({ node }) => node)), []);
  const webGraph = parseGraphData(JSON.parse(JSON.stringify({ nodes: result.nodes.map(({ node }) => node) })));
  assert.deepEqual(webGraph.edges.map(({ source, target, label }) => [source, target, label]), [
    ["caller", "callee", "CALLS"], ["caller", "callee", "IMPORTS"],
  ]);
  assert.deepEqual(verify([caller, callee, unrelated]).report.issues, []);
});

test("verification checks actual outgoing handlers and closes the graph after quarantine", () => {
  const badSpan = fn("bad-span");
  badSpan.line_range = { start: 1, end: 10 };
  const handler = fn("handler");
  const view: Extract<StrictGraphNode, { type: "Class" }> =
    { ...base("view"), type: "Class", extends: null, visibility: "public" };
  const badPath = endpoint("bad-handler-path");
  const fakeType = endpoint("fake-handler-type");
  const incomingOnly = endpoint("incoming-only");
  const valid = endpoint("valid");
  const unresolved = endpoint("unresolved", "UNSPECIFIED");
  const classView = endpoint("class-view", "UNSPECIFIED");
  badPath.direct_dependencies.push(relation(badSpan, "HANDLES"));
  fakeType.direct_dependencies.push({ ...relation(incomingOnly, "HANDLES"), type: "Function" });
  incomingOnly.direct_dependents.push(relation(handler, "HANDLES"));
  handler.direct_dependencies.push(relation(fakeType, "CALLS"));
  handler.direct_dependents.push(relation(badPath, "CALLS"));
  valid.direct_dependencies.push(relation(handler, "HANDLES"));
  classView.direct_dependencies.push(relation(view, "HANDLES"));

  const result = verify([badSpan, handler, view, badPath, fakeType, incomingOnly, valid, unresolved, classView]);
  assert.deepEqual(result.nodes.map(({ node }) => node.id), ["handler", "view", "valid", "unresolved", "class-view"]);
  assert.deepEqual(new Set(result.report.quarantinedIds), new Set(["bad-span", "bad-handler-path", "fake-handler-type", "incoming-only"]));
  assert.deepEqual(handler.direct_dependencies, []);
  assert.deepEqual(handler.direct_dependents, [relation(valid, "HANDLES")]);
  assert.equal(result.report.issues.find(issue => issue.nodeId === "unresolved")?.severity, "warning");
});

test("verification rejects invalid spans even for unread files and location-exempt node types", () => {
  const missingFile = { ...fn("missing-file"), file_path: null };
  const missingSpan = { ...fn("missing-span"), line_range: null };
  const unreadSpan = { ...fn("unread-span"), file_path: "src/unread.ts", line_range: { start: 1, end: 2 ** 53 } };
  const asset: Extract<StrictGraphNode, { type: "Asset" }> =
    { ...base("asset"), type: "Asset", file_path: "asset.png", line_range: null, assetKind: "image" };
  const author: Extract<StrictGraphNode, { type: "Author" }> =
    { ...base("author"), type: "Author", file_path: null, line_range: { start: 0, end: 1 }, displayName: "Author", commitCount: 1 };
  const invalidSpan = { ...fn("reversed-span"), line_range: { start: 2, end: 1 } };
  assert.ok(assertSchemaConformance([unreadSpan, author, invalidSpan]).every(issue => issue.includes("line_range")));
  assert.equal(assertSchemaConformance([unreadSpan, author, invalidSpan]).length, 3);

  const result = verify([missingFile, missingSpan, unreadSpan, asset, author, invalidSpan],
    new Set(["src/unread.ts", "asset.png"]));
  assert.deepEqual(result.nodes.map(({ node }) => node.id), ["asset"]);
  assert.deepEqual(result.report.quarantinedIds, ["missing-file", "missing-span", "unread-span", "author", "reversed-span"]);
  assert.deepEqual(assertSchemaConformance(result.nodes.map(({ node }) => node)), []);
});
