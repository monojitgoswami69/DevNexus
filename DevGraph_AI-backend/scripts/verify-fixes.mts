import { collectLocalSources } from './collect-local.mts';
import { runStage1 } from "../src/lib/pipeline/stage1-ast";
import { runStage2 } from "../src/lib/pipeline/stage2-classify";
import { runStage3, assertSchemaConformance } from "../src/lib/pipeline/stage3-verify";
import { isSystemTable } from "../src/lib/pipeline/sql-extract";
import type { StrictGraphNode } from "../src/lib/types";

const target = process.argv[2] ?? 'fixtures/express-app';
const files = collectLocalSources(target);

const s1 = await runStage1(files);
const s2 = runStage2(s1, {
  repoUrl: "https://github.com/test/repo", repoName: target.split("/").pop()!,
  packageJson: files["package.json"] ?? null,
  requirementsTxt: files["requirements.txt"] ?? null,
  pyprojectToml: files["pyproject.toml"] ?? null,
  allFiles: files,
  tree: Object.keys(files),
  commitHistory: [],
});
const s3 = runStage3(s2.nodes, files);
const nodes: StrictGraphNode[] = s3.nodes.map((n) => n.node);

console.log(`\n=== FIX VERIFICATION for ${target.split("/").pop()} ===\n`);
console.log(`Total nodes: ${nodes.length}`);

// ── Fix 3: System table filtering ─────────────────────────────────────────────
console.log("\n--- Fix 3: System Table Filtering ---");
const dbTables = nodes.filter(n => n.type === "DBTable");
const sysTables = dbTables.filter(n => isSystemTable(n.name));
const appTables = dbTables.filter(n => !isSystemTable(n.name));
console.log(`  DBTable nodes: ${dbTables.length} (was 20 before fix)`);
console.log(`  System tables (filtered): ${sysTables.length}`);
console.log(`  Application tables: ${appTables.length}`);
for (const t of appTables) console.log(`    ${t.name} cols=${t.columns.length}`);
if (sysTables.length > 0) {
  console.log(`  SYSTEM TABLES STILL PRESENT (should be 0):`);
  for (const t of sysTables) console.log(`    ${t.name}`);
}

// ── Fix 1: Import-aware call resolution ──────────────────────────────────────
console.log("\n--- Fix 1: Import-Aware Call Resolution ---");
let totalCalls = 0;
let crossFileCalls = 0;
for (const n of nodes) {
  const calls = n.direct_dependencies.filter(d => d.relationship === "CALLS");
  totalCalls += calls.length;
  for (const c of calls) {
    if (c.id && n.file_path && c.id !== n.id) {
      // Check if the target is in a different file
      const target = nodes.find(x => x.id === c.id);
      if (target && target.file_path && target.file_path !== n.file_path) {
        crossFileCalls++;
      }
    }
  }
}
console.log(`  Total CALLS edges: ${totalCalls}`);
console.log(`  Cross-file CALLS edges: ${crossFileCalls}`);
console.log(`  (Before fix: many cross-file calls were dropped due to ambiguity)`);

// ── Fix 2: ORM query builder table access ──────────────────────────────────────
console.log("\n--- Fix 2: ORM Query Builder Table Access ---");
let ormReads = 0, ormWrites = 0;
for (const n of nodes) {
  if (n.type !== "Function") continue;
  const reads = n.direct_dependencies.filter(d => d.relationship === "READS_FROM");
  const writes = n.direct_dependencies.filter(d => d.relationship === "WRITES_TO");
  ormReads += reads.length;
  ormWrites += writes.length;
}
console.log(`  Total READS_FROM edges: ${ormReads}`);
console.log(`  Total WRITES_TO edges: ${ormWrites}`);

// ── Fix 4: tested_by using AST ─────────────────────────────────────────────────
console.log("\n--- Fix 4: tested_by (AST-based) ---");
const fnsWithTests = nodes.filter(n => n.type === "Function").filter(n => n.tested_by.length > 0);
console.log(`  Functions with tested_by: ${fnsWithTests.length}`);
for (const fn of fnsWithTests) {
  console.log(`    ${fn.name} -> ${fn.tested_by.join(", ")}`);
}

// ── Fix 5: Per-file commit history ────────────────────────────────────────────
console.log("\n--- Fix 5: Per-File Commit History ---");
// With empty commitHistory input, all nodes should have [] — this just verifies the mechanism works
const serviceNode = nodes.find(n => n.type === "Service");
console.log(`  Service commit_history: ${serviceNode?.commit_history.length ?? 0} commits (shared)`);
const fnNodes = nodes.filter(n => n.type === "Function" && n.file_path);
const uniqueCommitCounts = new Set(fnNodes.map(n => n.commit_history.length));
console.log(`  Function commit_history lengths: ${[...uniqueCommitCounts].join(", ")} (should all be 0 with empty input)`);

// ── Overall ────────────────────────────────────────────────────────────────────
console.log("\n--- Overall ---");
const violations = assertSchemaConformance(nodes);
console.log(`  Schema violations: ${violations.length}`);
console.log(`  Stage 3 passed: ${s3.report.passed}`);
console.log(`  Issues: ${s3.report.issues.length}`);

// Edge type summary
const edgeTypes: Record<string, number> = {};
for (const n of nodes) {
  for (const d of n.direct_dependencies) {
    edgeTypes[d.relationship] = (edgeTypes[d.relationship] ?? 0) + 1;
  }
}
console.log(`  Edge types: ${JSON.stringify(edgeTypes)}`);

// Asymmetry check
let asymmetric = 0;
for (const n of nodes) {
  for (const dep of n.direct_dependencies) {
    const target = nodes.find(x => x.id === dep.id);
    if (!target) { asymmetric++; continue; }
    const mirrored = target.direct_dependents.some(d => d.id === n.id && d.relationship === dep.relationship);
    if (!mirrored) asymmetric++;
  }
}
console.log(`  Asymmetric edges: ${asymmetric}`);
if (sysTables.length || violations.length || !s3.report.passed || asymmetric) process.exitCode = 1;
