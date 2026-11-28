import assert from "node:assert/strict";
import { collectLocalSources } from "./collect-local.mts";
import { runStage1 } from "../src/lib/pipeline/stage1-ast";
import { runStage2 } from "../src/lib/pipeline/stage2-classify";
import { runStage3 } from "../src/lib/pipeline/stage3-verify";
import type { NodeRelation, StrictGraphNode } from "../src/lib/types";

const target = "fixtures/complex-app";
const files = collectLocalSources(target);
const stage1 = await runStage1(files);
const stage2 = runStage2(stage1, {
  repoUrl: "https://github.com/local/complex-parser-fixture",
  repoName: "complex-parser-fixture",
  packageJson: files["package.json"] ?? null,
  requirementsTxt: files["requirements.txt"] ?? null,
  pyprojectToml: files["pyproject.toml"] ?? null,
  allFiles: files,
  tree: Object.keys(files),
  commitHistory: [],
});
const stage3 = runStage3(stage2.nodes, files);
const nodes = stage3.nodes.map(({ node }) => node);

function node(name: string, type?: string): StrictGraphNode {
  const result = nodes.find((candidate) => candidate.name === name && (!type || candidate.type === type));
  assert.ok(result, `missing ${type ?? "node"} '${name}'`);
  return result;
}

function hasRelation(sourceName: string, targetName: string, relationship: string): boolean {
  const source = nodes.find((candidate) => candidate.name === sourceName);
  return Boolean(source?.direct_dependencies.some((relation: NodeRelation) => relation.name === targetName && relation.relationship === relationship));
}

function endpointHasHandler(name: string): boolean {
  const endpoint = node(name, "APIEndpoint");
  return endpoint.direct_dependencies.some((relation) => relation.relationship === "HANDLES" && relation.type === "Function");
}

assert.equal(stage1.failures.length, 0);
const broken = stage1.parsed.find((parsed) => parsed.file.path === "src/broken.py");
assert.ok(broken?.parseErrors.length, "malformed source should be reported without aborting the run");

node("GET /users/:id", "APIEndpoint");
node("POST /users", "APIEndpoint");
assert.equal(endpointHasHandler("PATCH /factory"), true, "factory-created handlers should remain represented");
assert.equal(endpointHasHandler("GET /namespace/:id"), true, "namespace imports should resolve to the imported function");
node("GET /metrics", "APIEndpoint");
node("UserController", "Class");
const users = node("users", "DBTable") as Extract<StrictGraphNode, { type: "DBTable" }>;
assert.deepEqual(users.columns.map((column: { name: string }) => column.name).sort(), ["age", "email", "id"]);

const validateTokens = nodes.filter((candidate) => candidate.name === "validateToken");
assert.equal(validateTokens.length, 2, "duplicate names should remain distinct nodes");
assert.notEqual(validateTokens[0].id, validateTokens[1].id);
assert.ok(hasRelation("getUserProfile", "validateToken", "CALLS"));
assert.ok(hasRelation("getUserProfile", "getUser", "CALLS"));
assert.ok(hasRelation("namespaceHandler", "getUserProfile", "CALLS"));
assert.ok(hasRelation("getUser", "users", "READS_FROM"));
assert.ok(hasRelation("createUser", "users", "WRITES_TO"));

let asymmetric = 0;
for (const source of nodes) {
  for (const relation of source.direct_dependencies) {
    const target = nodes.find((candidate) => candidate.id === relation.id);
    if (!target || !target.direct_dependents.some((back: { id: string; relationship: string }) => back.id === source.id && back.relationship === relation.relationship)) {
      asymmetric++;
    }
  }
}

assert.equal(asymmetric, 0);
assert.equal(stage3.report.passed, true, JSON.stringify(stage3.report.issues));
console.log(`Complex parser checks passed: ${nodes.length} nodes, ${stage2.nodes.reduce((count, item) => count + item.node.direct_dependencies.length, 0)} dependency edges.`);
