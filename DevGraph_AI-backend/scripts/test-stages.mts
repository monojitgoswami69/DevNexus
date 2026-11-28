import { collectLocalSources } from './collect-local.mts';
import { runStage1 } from "../src/lib/pipeline/stage1-ast";
import { runStage2 } from "../src/lib/pipeline/stage2-classify";
import { runStage3 } from "../src/lib/pipeline/stage3-verify";
import { assertSchemaConformance } from "../src/lib/pipeline/stage3-verify";

const target = process.argv[2] ?? "fixtures/express-app";
const files = collectLocalSources(target);

const s1 = await runStage1(files);
console.log(`STAGE 1: ${s1.parsed.length} parsed, ${s1.skipped.length} skipped, ${s1.failures.length} failed`);

const s2 = runStage2(s1, {
  repoUrl: "https://github.com/local/fixture",
  repoName: target.split("/").pop()!,
  packageJson: files["package.json"] ?? null,
  requirementsTxt: files["requirements.txt"] ?? null,
  pyprojectToml: files["pyproject.toml"] ?? null,
  allFiles: files,
  tree: Object.keys(files),
  commitHistory: [],
});
console.log(`\nSTAGE 2: ${s2.nodes.length} nodes, framework: ${s2.repoFramework.framework}`);
console.log("Framework by file:");
for (const [f, ev] of Object.entries(s2.frameworkByFile)) {
  console.log(`  ${f}: ${ev.framework} (${ev.confidence}) [${ev.signals.join("; ")}]`);
}
for (const wn of s2.nodes) {
  const n = wn.node;
  console.log(`  ${n.type.padEnd(16)} ${n.id.padEnd(42)} ${n.name}`);
}
console.log(`\n${"-".repeat(60)}\n`);

const s3 = runStage3(s2.nodes, files);
console.log(`STAGE 3: passed=${s3.report.passed}, ${s3.report.issues.length} issues, ${s3.report.quarantinedIds.length} quarantined`);
for (const i of s3.report.issues) {
  console.log(`  [${i.severity}] ${i.code} ${i.nodeId}: ${i.detail.slice(0, 80)}`);
}

const violations = assertSchemaConformance(s3.nodes.map((n) => n.node));
console.log(`\nSCHEMA: ${violations.length === 0 ? "ALL CONFORM ✓" : `${violations.length} VIOLATIONS`}`);
for (const v of violations.slice(0, 5)) console.log(`  ✗ ${v}`);

console.log(`\nSummary by type:`);
const byType = new Map<string, number>();
for (const wn of s3.nodes) byType.set(wn.node.type, (byType.get(wn.node.type) ?? 0) + 1);
for (const [type, count] of byType) console.log(`  ${type}: ${count}`);
if (s1.failures.length || !s3.report.passed || violations.length) process.exitCode = 1;
