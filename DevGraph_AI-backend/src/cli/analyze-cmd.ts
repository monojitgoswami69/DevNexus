/**
 * `devgraph analyze <path|url>` — one-shot pipeline run to the terminal.
 */

import { resolve } from "path";
import { writeFileSync } from "fs";
import { createJob, getJob, runPipeline } from "@/lib/pipeline/orchestrator";
import { parseLocalPath, isLocalAnalysisEnabled } from "@/lib/pipeline/repo-fetch";
import { parseGithubUrl } from "@/lib/pipeline/repo-fetch";
import type { PipelineJob } from "@/lib/pipeline/types";

interface AnalyzeFlags { json: boolean; out: string | undefined; full: boolean }

function parseFlags(argv: string[]): AnalyzeFlags {
  return {
    json: argv.includes("--json"),
    out: argv.find((a) => a.startsWith("--out="))?.slice(6),
    full: argv.includes("--full"),
  };
}

function byCounter<T extends string>(items: T[]): Map<T, number> {
  const map = new Map<T, number>();
  for (const item of items) map.set(item, (map.get(item) ?? 0) + 1);
  return new Map([...map.entries()].sort((a, b) => b[1] - a[1]));
}

export async function runAnalyze(targetArg: string, argv: string[]): Promise<void> {
  const flags = parseFlags(argv);
  const isHttp = /^https?:\/\//i.test(targetArg);

  let localPath: string | undefined;
  let repoUrl: string;
  if (isHttp) {
    if (!parseGithubUrl(targetArg)) {
      console.error(`'${targetArg}' is not a recognisable GitHub repository URL.`);
      process.exitCode = 1;
      return;
    }
    repoUrl = targetArg;
  } else {
    const expanded = targetArg.startsWith("~/")
      ? resolve(process.env.HOME ?? ".", targetArg.slice(2))
      : resolve(targetArg);
    if (!isLocalAnalysisEnabled()) {
      console.error("Local analysis is disabled. Set DEVGRAPH_LOCAL_ANALYSIS=1.");
      process.exitCode = 1;
      return;
    }
    const resolved = parseLocalPath(expanded);
    if (!resolved) {
      console.error(`'${targetArg}' is not a readable directory.`);
      process.exitCode = 1;
      return;
    }
    localPath = resolved;
    repoUrl = resolved;
  }

  console.error(`Analyzing ${repoUrl} …`);
  const job: PipelineJob = createJob(repoUrl);
  if (localPath) job.localPath = localPath;
  await runPipeline(job);

  if (flags.full) {
    // The graph is already built; wait for commit enrichment + (optional) AI
    // analysis to finish so --full output is the completed graph.
    while (!["completed", "failed", "cancelled"].includes(getJob(job.id)?.status ?? "completed")) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  const final = getJob(job.id) ?? job;
  if (final.status === "failed") {
    console.error(`Analysis failed: ${final.error}`);
    process.exitCode = 1;
    return;
  }

  const result = final.result;
  if (!result) {
    console.error("No graph was produced.");
    process.exitCode = 1;
    return;
  }

  if (flags.json || flags.out) {
    const payload = JSON.stringify({ nodes: result.nodes, edges: result.edges, summary: result.summary }, null, 2);
    if (flags.out) {
      writeFileSync(flags.out, payload);
      console.error(`Graph written to ${flags.out}`);
    } else {
      process.stdout.write(payload);
    }
    if (flags.json) return;
  }

  const types = byCounter(result.nodes.map((n) => n.type));
  const rels = byCounter(result.edges.map((e) => e.label));
  console.log(`\nDevGraph analysis — ${result.detected_framework.framework} (${result.detected_framework.confidence})`);
  console.log(`${"─".repeat(52)}`);
  console.log(`nodes: ${result.nodes.length}   edges: ${result.edges.length}`);
  console.log(`  ${[...types.entries()].map(([t, c]) => `${t}:${c}`).join("  ")}`);
  console.log(`edges: ${[...rels.entries()].map(([t, c]) => `${t}:${c}`).join("  ")}`);
  const subsystems = result.nodes.filter((n) => n.type === "Subsystem");
  if (subsystems.length) {
    console.log(`subsystems: ${subsystems.slice(0, 6).map((s) => `${s.name} (${s.memberCount})`).join(", ")}`);
  }
  if (result.truncations.length) {
    console.log(`truncations (${result.truncations.length}):`);
    for (const t of result.truncations.slice(0, 6)) console.log(`  - ${t.detail}`);
  }
  if (result.degraded) console.log(`[degraded mode: ${result.degraded_reasons.join("; ")}]`);
  console.log(`stage3: ${result.reports.verification.passed ? "passed" : "COMPLETED WITH ERRORS"} — ${result.reports.verification.issues.length} issue(s), ${result.reports.verification.quarantinedIds.length} quarantined`);
}
