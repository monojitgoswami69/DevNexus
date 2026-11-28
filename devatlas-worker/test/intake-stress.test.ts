import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { collectRepository, maxSourceFiles } from "../src/repository";
import { buildStaticGraph } from "../src/static-graph";

const require = createRequire(import.meta.url);
const { parseGraphData } = require("../../lib/graphValidation.ts") as typeof import("../../lib/graphValidation");
const signal = () => new AbortController().signal;

test("the intake cap retains production source and reports skipped files", async t => {
  const directory = await mkdtemp(join(tmpdir(), "devatlas-intake-budget-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  await Promise.all(["examples", "src"].map(name => mkdir(join(directory, name))));
  const names = Array.from({ length: maxSourceFiles + 2 }, (_, n) => `test_${String(n).padStart(5, "0")}.py`);
  for (let i = 0; i < names.length; i += 100) {
    await Promise.all(names.slice(i, i + 100).map(name => writeFile(join(directory, "examples", name), "")));
  }
  await writeFile(join(directory, "src", "root.py"), "def root(): return 1\n");
  const repository = await collectRepository(directory, signal());
  assert.equal(repository.compatibility.supported_files, maxSourceFiles + 3);
  assert.equal(repository.loadedSource, maxSourceFiles);
  assert.equal(repository.skippedSource, 3);
  assert.ok(Object.hasOwn(repository.files, "src/root.py"));
  assert.deepEqual(repository.tree, [...repository.tree].sort());

  const abort = new AbortController();
  abort.abort();
  await assert.rejects(collectRepository(directory, abort.signal), { name: "AbortError" });
});

test("malformed bytes and long declarations do not invalidate a legitimate graph", async t => {
  const directory = await mkdtemp(join(tmpdir(), "devatlas-intake-encoding-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const prefix = "g".repeat(1300);
  await writeFile(join(directory, "bad.py"), Buffer.from([255, 254, 65, 66]));
  await writeFile(join(directory, "bom.py"), "\uFEFFdef decoded(): return 1\n");
  await writeFile(join(directory, "definitions.ts"), `export function ${prefix}First() { return 1; }\nexport function ${prefix}Second() { return 2; }\n`);
  const repository = await collectRepository(directory, signal());
  assert.equal(repository.loadedSource, 2);
  assert.equal(repository.skippedSource, 1);
  assert.equal(repository.files["bom.py"]?.startsWith("def"), true);
  const graph = parseGraphData(await buildStaticGraph(directory, repository, "fixture", "encoding", signal(), () => {}));
  const declarations = graph.nodes.filter(node => node.file_path === "definitions.ts" && node.type === "Function");
  assert.equal(declarations.length, 2);
  assert.notEqual(declarations[0]?.id, declarations[1]?.id);
  assert.ok(declarations.every(node => node.id.length <= 500 && node.name.length <= 1000));
  assert.ok(graph.truncations?.some(item => item.detail.includes("shortened display fields")));
  assert.ok(!graph.nodes.some(node => node.file_path === "bad.py"));
});

test("decision anchors preserve file identity and ignore comment-like string content", async t => {
  const directory = await mkdtemp(join(tmpdir(), "devatlas-comment-ast-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  for (const [folder, detail] of [["alpha", "Alpha needs a stable input"], ["beta", "Beta needs a separate cache"]] as const) {
    await mkdir(join(directory, folder));
    await writeFile(join(directory, folder, "index.ts"), [
      "export class Handler {",
      "  run() {",
      `    // WHY: ${detail}`,
      '    return "// WHY: this text lives inside a string";',
      "  }",
      "}",
      "",
    ].join("\n"));
  }
  const repository = await collectRepository(directory, signal());
  const graph = parseGraphData(await buildStaticGraph(directory, repository, "fixture", "comments", signal(), () => {}));
  const decisions = graph.nodes.filter(node => node.type === "Decision");
  assert.deepEqual(decisions.map(node => node.file_path), ["alpha/index.ts", "beta/index.ts"]);
  assert.equal(new Set(decisions.map(node => node.id)).size, 2);
  for (const decision of decisions) {
    const governs = decision.direct_dependencies.find(edge => edge.relationship === "GOVERNS");
    assert.equal(governs?.name, "run");
    const handler = graph.nodes.find(node => node.id === governs?.id);
    assert.equal(handler?.file_path, decision.file_path);
  }
});
