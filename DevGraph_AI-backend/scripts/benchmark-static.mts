import { performance } from "node:perf_hooks";
import { collectLocalSources } from "./collect-local.mts";
import { languageForPath } from "../src/lib/pipeline/ast-engine";
import { runStage1 } from "../src/lib/pipeline/stage1-ast";
import { runStage2 } from "../src/lib/pipeline/stage2-classify";
import { runStage3 } from "../src/lib/pipeline/stage3-verify";

type Timing = {
  total: number;
  stage1: number;
  stage2: number;
  stage3: number;
  files: number;
  nodes: number;
};

function option(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const value = process.argv.find((arg) => arg.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

function buildWorkload(target: string, scale: number): {
  files: Record<string, string>;
  manifests: { packageJson: string | null; requirementsTxt: string | null; pyprojectToml: string | null };
} {
  const base = collectLocalSources(target);
  const sourceEntries = Object.entries(base).filter(([path]) => languageForPath(path));
  if (!sourceEntries.length) throw new Error(`No supported source files found in ${target}`);

  const files: Record<string, string> = {};
  for (const [path, content] of Object.entries(base)) {
    if (!languageForPath(path)) files[path] = content;
  }

  for (let copy = 0; copy < scale; copy++) {
    for (const [path, content] of sourceEntries) {
      files[`copy-${copy}/${path}`] = content;
    }
  }

  return {
    files,
    manifests: {
      packageJson: base["package.json"] ?? null,
      requirementsTxt: base["requirements.txt"] ?? null,
      pyprojectToml: base["pyproject.toml"] ?? null,
    },
  };
}

async function runOnce(
  files: Record<string, string>,
  manifests: { packageJson: string | null; requirementsTxt: string | null; pyprojectToml: string | null },
): Promise<Timing> {
  const totalStart = performance.now();
  const stage1Start = performance.now();
  const stage1 = await runStage1(files);
  const stage1Time = performance.now() - stage1Start;

  const stage2Start = performance.now();
  const stage2 = runStage2(stage1, {
    repoUrl: "https://github.com/local/performance-fixture",
    repoName: "performance-fixture",
    ...manifests,
    allFiles: files,
  tree: Object.keys(files),
  commitHistory: [],
  });
  const stage2Time = performance.now() - stage2Start;

  const stage3Start = performance.now();
  runStage3(stage2.nodes, files);
  const stage3Time = performance.now() - stage3Start;

  return {
    total: performance.now() - totalStart,
    stage1: stage1Time,
    stage2: stage2Time,
    stage3: stage3Time,
    files: Object.keys(files).length,
    nodes: stage2.nodes.length,
  };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function report(label: string, samples: Timing[]): void {
  const fields: (keyof Timing)[] = ["total", "stage1", "stage2", "stage3"];
  console.log(`${label}: samples=${samples.length} files=${samples[0].files} nodes=${samples[0].nodes}`);
  for (const field of fields) {
    const values = samples.map((sample) => sample[field]);
    console.log(
      `  ${field}: median=${median(values).toFixed(2)}ms ` +
      `p10=${percentile(values, 0.1).toFixed(2)}ms p90=${percentile(values, 0.9).toFixed(2)}ms`,
    );
  }
}

const target = process.argv.find((arg) => !arg.startsWith("--") && arg !== process.argv[0] && arg !== process.argv[1]) ?? "fixtures/complex-app";
const scale = Math.max(1, Number(option("scale", "8")) || 8);
const runs = Math.max(3, Number(option("runs", "7")) || 7);
const workload = buildWorkload(target, scale);

console.log(`Workload: target=${target} scale=${scale} sourceFiles=${Object.keys(workload.files).length}`);
await runOnce(workload.files, workload.manifests);

const samples: Timing[] = [];
for (let i = 0; i < runs; i++) samples.push(await runOnce(workload.files, workload.manifests));
report("warm", samples);
