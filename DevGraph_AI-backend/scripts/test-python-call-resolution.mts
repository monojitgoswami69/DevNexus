import assert from "node:assert/strict";
import { runStage1 } from "../src/lib/pipeline/stage1-ast";
import { runStage2 } from "../src/lib/pipeline/stage2-classify";

const files = {
  "helpers.py": `def target():\n    return 1\n`,
  "caller.py": `def caller():\n    from helpers import target\n    return target()\n`,
  "conditional.py": `def conditional(flag):\n    if flag:\n        from helpers import target\n    return target()\n`,
};

const stage1 = await runStage1(files);
assert.equal(stage1.failures.length, 0, `parser failures: ${JSON.stringify(stage1.failures)}`);
const stage2 = runStage2(stage1, {
  repoUrl: "https://github.com/local/python-call-resolution",
  repoName: "python-call-resolution",
  packageJson: null,
  requirementsTxt: null,
  pyprojectToml: null,
  allFiles: files,
  tree: Object.keys(files),
  commitHistory: [],
});
const functions = stage2.nodes.filter(({ node }) => node.type === "Function").map(({ node }) => node);
const fn = (name: string, path: string) => {
  const found = functions.find((node) => node.name === name && node.file_path === path);
  assert.ok(found, `missing function ${name} in ${path}`);
  return found;
};
const target = fn("target", "helpers.py");
const callsTarget = (name: string, path: string) => fn(name, path).direct_dependencies
  .filter((edge) => edge.relationship === "CALLS").some((edge) => edge.id === target.id);

assert.ok(callsTarget("caller", "caller.py"), "a direct function-body import resolves to its target");
assert.ok(!callsTarget("conditional", "conditional.py"), "a branch-local import is not assumed to execute");

console.log("Python call resolution checks passed.");
