/**
 * Local no-credential pipeline harness.
 *
 * Runs the deterministic stages against a directory on disk. It deliberately
 * does not load .env/.myenv and does not invoke model-backed stages, so it is
 * safe to use for parser and graph-formation checks:
 *
 *   npx tsx scripts/run-local.mts fixtures/express-app
 */

import { collectLocalSources } from './collect-local.mts';
import { runStage1 } from "../src/lib/pipeline/stage1-ast";
import { runStage2 } from "../src/lib/pipeline/stage2-classify";
import { assertSchemaConformance, runStage3 } from "../src/lib/pipeline/stage3-verify";

const target = process.argv[2];
if (!target) {
  console.error("usage: run-local.mts <directory>");
  process.exit(1);
}

const files = collectLocalSources(target);

const stage1 = await runStage1(files);
const stage2 = runStage2(stage1, {
  repoUrl: "https://github.com/local/fixture",
  repoName: target.split("/").pop() ?? "fixture",
  packageJson: files["package.json"] ?? null,
  requirementsTxt: files["requirements.txt"] ?? null,
  pyprojectToml: files["pyproject.toml"] ?? null,
  allFiles: files,
  tree: Object.keys(files),
  commitHistory: [],
});
const stage3 = runStage3(stage2.nodes, files);
const nodes = stage3.nodes.map((working) => working.node);
const violations = assertSchemaConformance(nodes);
const edgeKeys = new Set<string>();
let edgeCount = 0;
let asymmetricEdges = 0;
for (const node of nodes) {
  for (const relation of node.direct_dependencies) {
    edgeCount++;
    const key = `${node.id}|${relation.id}|${relation.relationship}`;
    edgeKeys.add(key);
    const target = nodes.find((candidate) => candidate.id === relation.id);
    if (!target || !target.direct_dependents.some(
      (dependent: { id: string; relationship: string }) =>
        dependent.id === node.id && dependent.relationship === relation.relationship,
    )) {
      asymmetricEdges++;
    }
  }
}

console.log(`FILES: ${Object.keys(files).length}`);
console.log(`STAGE 1: parsed=${stage1.parsed.length} skipped=${stage1.skipped.length} failed=${stage1.failures.length}`);
console.log(`STAGE 2: nodes=${stage2.nodes.length} framework=${stage2.repoFramework.framework}`);
console.log(`STAGE 3: passed=${stage3.report.passed} issues=${stage3.report.issues.length} quarantined=${stage3.report.quarantinedIds.length}`);
console.log(`SCHEMA: ${violations.length === 0 ? "all nodes conform" : `${violations.length} violation(s)`}`);
console.log(`GRAPH: edges=${edgeCount} unique=${edgeKeys.size} asymmetric=${asymmetricEdges}`);

if (stage1.failures.length) {
  for (const failure of stage1.failures) console.log(`  parse failure: ${failure.path} — ${failure.reason}`);
}
for (const issue of stage3.report.issues) {
  console.log(`  [${issue.severity}] ${issue.code} ${issue.nodeId}: ${issue.detail}`);
}
for (const violation of violations) console.log(`  schema violation: ${violation}`);

if (stage1.failures.length || !stage3.report.passed || violations.length || asymmetricEdges || edgeKeys.size !== edgeCount) {
  process.exitCode = 1;
}
