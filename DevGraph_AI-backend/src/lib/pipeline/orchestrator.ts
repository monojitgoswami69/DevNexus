/**
 * Pipeline orchestrator — 3-phase architecture.
 *
 * Phase 1 (static, fast):     clone → parse → classify → verify → persist graph
 * Phase 2 (static, background): fetch full commit history, update node commit_history
 * Phase 3 (AI, background):   per-node rolling-window agentic analysis
 *
 * Phase 1 returns the graph immediately. Phase 2 enriches commit data.
 * Phase 3 starts only after Phase 2 completes.
 */

import { randomUUID } from "crypto";
import { PipelineError } from './errors';
import type { CommitDetail } from "@/lib/types";
import type {
  GraphEdge, PipelineJob, PipelineResult, StageName, StageProgress, TruncationNotice,
} from "@/lib/pipeline/types";
import { fetchRepository, fetchLocalRepository, parseGithubUrl, fetchFullCommitHistory } from "@/lib/pipeline/repo-fetch";
import { runStage1 } from "@/lib/pipeline/stage1-ast";
import { runStage2 } from "@/lib/pipeline/stage2-classify";
import { runStage3, assertSchemaConformance } from "@/lib/pipeline/stage3-verify";
import { runAgenticAnalysis } from "@/lib/pipeline/stage5-analyze";
import { checkGeminiAvailability } from "@/lib/pipeline/gemini-client";

// ─── Job store ────────────────────────────────────────────────────────────────

const jobs = new Map<string, PipelineJob>();
const JOB_TTL_MS = 60 * 60 * 1000;
const MAX_JOBS = 100;
/**
 * Ceiling on simultaneously active (non-terminal) pipelines. Each job clones a
 * repository to /tmp and walks it, so an unbounded fan-out of concurrent jobs
 * exhausts disk and CPU. Excess start requests are rejected with 429.
 */
export const MAX_ACTIVE_JOBS = 3;

function isTerminal(job: PipelineJob): boolean {
  return job.status === "completed" || job.status === "failed" || job.status === "cancelled";
}

function evictStaleJobs(): void {
  const now = Date.now();
  for (const [id, job] of jobs) {
    const age = now - new Date(job.updatedAt).getTime();
    // Age is measured from the last progress update, so a genuinely running
    // pipeline keeps refreshing `updatedAt` and survives; only zombie jobs
    // (crashed runners, stuck stages) and old finished jobs are evicted.
    if (age > JOB_TTL_MS) {
      jobs.delete(id);
    }
  }
  if (jobs.size > MAX_JOBS) {
    const finished = [...jobs.values()]
      .filter(isTerminal)
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    for (const job of finished.slice(0, jobs.size - MAX_JOBS)) jobs.delete(job.id);
  }
}

/** Number of jobs that occupy a pipeline slot (queued or mid-run). */
export function countActiveJobs(): number {
  let active = 0;
  for (const job of jobs.values()) {
    if (!isTerminal(job) && !job.cancelRequested) active++;
  }
  return active;
}

const STAGE_ORDER: StageName[] = [
  "fetch", "stage1_ast", "stage2_classify", "stage3_verify", "persist",
  "commit_history", "ai_analysis",
];

const STAGE_LABEL: Record<StageName, string> = {
  fetch: "Cloning repository (shallow)",
  stage1_ast: "Stage 1 — AST parsing",
  stage2_classify: "Stage 2 — framework attribution and classification",
  stage3_verify: "Stage 3 — internal verification",
  persist: "Persisting graph",
  commit_history: "Fetching full commit history",
  ai_analysis: "AI analysis (per-node, rolling windows)",
};

function newStages(): StageProgress[] {
  return STAGE_ORDER.map((stage) => ({
    stage,
    status: "pending",
    startedAt: null,
    finishedAt: null,
    detail: STAGE_LABEL[stage],
    progress: 0,
  }));
}

export function createJob(repoUrl: string, indexId?: string, localPath?: string): PipelineJob {
  evictStaleJobs();
  const now = new Date().toISOString();
  const job: PipelineJob = {
    id: randomUUID(),
    status: "queued",
    repoUrl,
    ...(localPath !== undefined ? { localPath } : {}),
    ...(indexId !== undefined ? { indexId } : {}),
    createdAt: now,
    updatedAt: now,
    stages: newStages(),
    error: null,
    result: null,
    cancelRequested: false,
  };
  jobs.set(job.id, job);
  return job;
}

export function getJob(id: string): PipelineJob | null {
  return jobs.get(id) ?? null;
}

export function listJobs(): PipelineJob[] {
  return [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function cancelJob(id: string): PipelineJob | null {
  const job = jobs.get(id);
  if (!job || job.cancelRequested || job.status === "completed" || job.status === "failed" || job.status === "cancelled") return null;
  job.cancelRequested = true;
  touch(job);
  return job;
}

// ─── Progress helpers ─────────────────────────────────────────────────────────

function touch(job: PipelineJob): void {
  job.updatedAt = new Date().toISOString();
}

function startStage(job: PipelineJob, stage: StageName, detail?: string): void {
  const s = job.stages.find((x) => x.stage === stage)!;
  s.status = "running";
  s.startedAt = new Date().toISOString();
  s.progress = 0;
  if (detail) s.detail = detail;
  touch(job);
}

function finishStage(job: PipelineJob, stage: StageName, detail: string): void {
  const s = job.stages.find((x) => x.stage === stage)!;
  s.status = "done";
  s.finishedAt = new Date().toISOString();
  s.progress = 1;
  s.detail = detail;
  touch(job);
}

function skipStage(job: PipelineJob, stage: StageName, detail: string): void {
  const s = job.stages.find((x) => x.stage === stage)!;
  s.status = "skipped";
  s.finishedAt = new Date().toISOString();
  s.progress = 1;
  s.detail = detail;
  touch(job);
}

function setProgress(job: PipelineJob, stage: StageName, value: number, detail?: string): void {
  const s = job.stages.find((x) => x.stage === stage)!;
  s.progress = Math.max(0, Math.min(1, value));
  if (detail) s.detail = detail;
  touch(job);
}

class PipelineCancelled extends Error {
  constructor() { super("Indexing cancelled by user"); }
}

function throwIfCancelled(job: PipelineJob): void {
  if (job.cancelRequested) throw new PipelineCancelled();
}

function markCancelled(job: PipelineJob): void {
  if (job.status === "cancelled") return;
  job.status = "cancelled";
  job.error = "Indexing cancelled by user";
  const running = job.stages.find((stage) => stage.status === "running");
  if (running) {
    running.status = "failed";
    running.finishedAt = new Date().toISOString();
    running.detail = job.error;
  }
  touch(job);
  void notifyIndexUpdate(job);
}

// ─── Pipeline runner ──────────────────────────────────────────────────────────

/**
 * Runs the full 3-phase pipeline. Phase 1 runs synchronously (the caller
 * can `await` it). Phases 2 and 3 run as fire-and-forget background tasks.
 */
export async function runPipeline(job: PipelineJob): Promise<void> {
  if (job.cancelRequested) {
    markCancelled(job);
    return;
  }
  job.status = "running";
  touch(job);
  console.log(`${new Date().toISOString()} pipeline ${job.id} started: ${job.repoUrl}`);

  const truncations: TruncationNotice[] = [];

  try {
    let ref: { owner: string; repo: string } | null = null;

    // ════════════════════════════════════════════════════════════════════════
    // PHASE 1: Static Graph Generation (no LLM)
    // ════════════════════════════════════════════════════════════════════════

    // ── Fetch (shallow clone OR native local directory) ────────────────────────
    startStage(job, "fetch");
    let fetched: Awaited<ReturnType<typeof fetchRepository>> & { repoRef?: { owner: string; repo: string } | null; repoName?: string };
    if (job.localPath) {
      const local = await fetchLocalRepository(job.localPath, (done, total) => {
        setProgress(job, "fetch", total ? done / total : 0, `Reading local directory (${done}/${total || "?"})`);
      });
      fetched = local;
      ref = local.repoRef;
      console.log(`${new Date().toISOString()} pipeline ${job.id} local analysis: ${job.localPath}`);
    } else {
      ref = parseGithubUrl(job.repoUrl);
      if (!ref) {
        throw new Error(
          `Could not parse '${job.repoUrl}' as a GitHub repository URL. ` +
          `Expected a form like https://github.com/owner/repo, or pass a local_path for native directory analysis.`,
        );
      }
      fetched = await fetchRepository(ref, (done, total) => {
        setProgress(job, "fetch", total ? done / total : 0, `Cloning + collecting files (${done}/${total || "?"})`);
      });
    }
    throwIfCancelled(job);
    truncations.push(...fetched.truncations);
    const repoName = fetched.repoName ?? ref?.repo ?? "repository";
    finishStage(job, "fetch",
      job.localPath
        ? `Read ${Object.keys(fetched.files).length} file(s) from ${job.localPath}`
        : `Cloned ${Object.keys(fetched.files).length} file(s) from ${fetched.defaultBranch}`);

    if (!Object.keys(fetched.files).length) {
      throw new Error("No parsable source files were found in this repository.");
    }

    // ── Stage 1: AST parse ─────────────────────────────────────────────────────
    startStage(job, "stage1_ast");
    const stage1 = await runStage1(fetched.files, (done, total) => {
      setProgress(job, "stage1_ast", total ? done / total : 0, `Parsed ${done}/${total} files`);
    });
    throwIfCancelled(job);
    finishStage(job, "stage1_ast",
      `Parsed ${stage1.parsed.length} file(s); ${stage1.failures.length} failure(s), ${stage1.skipped.length} skipped`);

    // Repositories written in languages we cannot parse (Go, Ruby, PHP, ...)
    // would otherwise "complete" as a pointless single-node graph. Fail with
    // an actionable message instead — observed on gin-gonic/gin.
    if (!stage1.parsed.length) {
      throw new Error(
        "No supported source files were found. DevGraph parses TypeScript, JavaScript, and Python repositories; " +
        "this repository contained none (manifests-only JSON/TOML/TXT files are read but not parsed).",
      );
    }

    if (stage1.failures.length) {
      truncations.push({
        what: "unparsable files", limit: 0, actual: stage1.failures.length,
        detail: `${stage1.failures.length} file(s) failed to parse: ${stage1.failures.slice(0, 3).map((f) => f.path).join(", ")}.`,
      });
    }

    // ── Stage 2: Classify ──────────────────────────────────────────────────────
    startStage(job, "stage2_classify");
    const stage2 = runStage2(stage1, {
      repoUrl: job.repoUrl,
      repoName,
      packageJson: fetched.files["package.json"] ?? null,
      requirementsTxt: fetched.files["requirements.txt"] ?? null,
      pyprojectToml: fetched.files["pyproject.toml"] ?? null,
      allFiles: fetched.files,
      tree: fetched.tree,
      commitHistory: fetched.commits,
      fileCommits: fetched.fileCommits,
    });
    throwIfCancelled(job);
    truncations.push(...stage2.truncations);
    finishStage(job, "stage2_classify",
      `Classified ${stage2.nodes.length} node(s); framework: ${stage2.repoFramework.framework}`);

    // ── Stage 3: Verify ────────────────────────────────────────────────────────
    startStage(job, "stage3_verify");
    const stage3 = runStage3(stage2.nodes, fetched.files, new Set(fetched.tree));
    throwIfCancelled(job);
    finishStage(job, "stage3_verify",
      `${stage3.report.passed ? "Passed" : "Completed with errors"}: ` +
      `${stage3.report.issues.length} issue(s), ${stage3.report.quarantinedIds.length} quarantined`);

    // ── Persist (Phase 1 complete) ─────────────────────────────────────────────
    startStage(job, "persist");
    const nodes = stage3.nodes.map((n) => n.node);

    const violations = assertSchemaConformance(nodes);
    if (violations.length) {
      throw new Error(`Internal error: ${violations.length} node(s) violate the schema. First: ${violations[0]}`);
    }

    const availability = checkGeminiAvailability();
    const degradedReasons: string[] = [];
    if (!availability.available) {
      degradedReasons.push(availability.reason ?? "No Gemini key");
    }

    const result: PipelineResult = {
      status: "success",
      repo_url: job.repoUrl,
      detected_framework: stage2.repoFramework,
      framework_by_file: stage2.frameworkByFile,
      total_files_inspected: Object.keys(fetched.files).length,
      nodes,
      edges: deriveEdges(nodes),
      summary: {
        total_components: nodes.length,
        functions: nodes.filter((n) => n.type === "Function").length,
        endpoints: nodes.filter((n) => n.type === "APIEndpoint").length,
        classes: nodes.filter((n) => n.type === "Class").length,
        dependencies: nodes.filter((n) => n.type === "ExternalPackage").length,
        services: nodes.filter((n) => n.type === "Service").length,
        db_tables: nodes.filter((n) => n.type === "DBTable").length,
        modules: nodes.filter((n) => n.type === "Module").length,
      },
      reports: { verification: stage3.report },
      truncations,
      degraded: !availability.available,
      degraded_reasons: [...new Set(degradedReasons)],
    };

    finishStage(job, "persist", `Graph ready: ${nodes.length} nodes`);
    job.result = result;
    job.status = "graph_built";
    touch(job);
    void notifyIndexUpdate(job);

    // ════════════════════════════════════════════════════════════════════════
    // PHASE 2: Commit History Enrichment (static, background)
    // ════════════════════════════════════════════════════════════════════════

    // Fire-and-forget — Phase 2 runs in the background. Local directories
    // without a GitHub origin have no remote history to fetch.
    if (!ref) {
      skipStage(job, "commit_history", "Skipped — local directory has no GitHub origin for commit enrichment");
      if (availability.available) {
        void runAIAnalysis(job, nodes, fetched.files);
      } else {
        skipStage(job, "ai_analysis", "Skipped — no Gemini key");
        job.status = "completed";
        touch(job);
        void notifyIndexUpdate(job);
      }
      return;
    }
    void enrichCommitHistory(job, ref, nodes).then(() => {
      if (job.cancelRequested) {
        markCancelled(job);
        return;
      }
      // Phase 3 starts after Phase 2 completes.
      if (availability.available) {
        return runAIAnalysis(job, nodes, fetched.files);
      } else {
        skipStage(job, "ai_analysis", "Skipped — no Gemini key");
        job.status = "completed";
        touch(job);
        void notifyIndexUpdate(job);
      }
    });

  } catch (e) {
    if (e instanceof PipelineCancelled || job.cancelRequested) {
      markCancelled(job);
      return;
    }
    job.status = "failed";
    job.error = e instanceof Error ? e.message : String(e);
    console.error(`${new Date().toISOString()} pipeline ${job.id} failed: ${job.error}`);
    const running = job.stages.find((s) => s.status === "running");
    if (running) {
      running.status = "failed";
      running.finishedAt = new Date().toISOString();
      running.detail = job.error;
    }
    touch(job);
    void notifyIndexUpdate(job);
  }
}

/**
 * Persist intermediate/terminal state without trusting a browser. The
 * callback is opt-in and requires the same secret on both services; local
 * parser-only runs remain completely offline.
 */
async function notifyIndexUpdate(job: PipelineJob): Promise<void> {
  const baseUrl = process.env.DEVGRAPH_FRONTEND_URL;
  const secret = process.env.DEVGRAPH_INTERNAL_SECRET;
  if (!baseUrl || !secret || !job.indexId) return;

  try {
    const endpoint = new URL(`/api/indexes/${encodeURIComponent(job.indexId)}/pipeline`, baseUrl).toString();
    const completedStages = job.stages.filter((stage) => stage.status === "done" || stage.status === "skipped").length;
    const totalStages = job.stages.length || 1;
    // Ship the full graph only when it actually changed — resending it on every
    // progress callback multiplied the payload several times per job.
    const graphChanged = job.status === "graph_built" || job.status === "completed";
    const nodes = job.result?.nodes;
    const graph = graphChanged && nodes && job.result?.edges ? { nodes, edges: job.result.edges } : undefined;
    const summary = job.result?.summary;

    const status = job.status;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-devgraph-internal-secret": secret,
      },
      body: JSON.stringify({
        status: job.status,
        run_id: job.runId,
        job_id: job.id,
        progress: Math.round((completedStages / totalStages) * 100),
        nodesCount: summary ? `${summary.total_components} Nodes • ${summary.functions} Functions` : undefined,
        errorMessage: job.error,
        graph,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new PipelineError('CALLBACK_REJECTED', `HTTP ${response.status}`);
    console.log(`${new Date().toISOString()} pipeline ${job.id} callback sent: status=${status}`);
  } catch (e) {
    // Polling remains the fallback if the callback target is unavailable.
    const detail = e instanceof PipelineError ? `${e.code}: ${e.message}` : 'CALLBACK_UNAVAILABLE';
    console.error(`${new Date().toISOString()} pipeline ${job.id} callback failed: ${detail}`);
  }
}

/**
 * Preserve the same directed relationship semantics used by the explorer:
 * `source` depends on `target`. The explicit edge list is a transport aid; the
 * node relation arrays remain the canonical graph representation.
 */
function deriveEdges(nodes: import("@/lib/types").StrictGraphNode[]): GraphEdge[] {
  const ids = new Set(nodes.map((node) => node.id));
  const seen = new Set<string>();
  const edges: GraphEdge[] = [];
  let sequence = 0;

  for (const node of nodes) {
    for (const relation of node.direct_dependencies) {
      if (!ids.has(relation.id)) continue;
      const key = `${node.id}|${relation.id}|${relation.relationship}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        id: `e${++sequence}`,
        source: node.id,
        target: relation.id,
        label: relation.relationship,
        // CALLS edges come from name/import resolution — the one relationship
        // kind that is derived rather than literally present in the source.
        provenance: relation.relationship === "CALLS" ? "resolved" : "extracted",
      });
    }
  }

  return edges;
}

// ─── Phase 2: Commit History ──────────────────────────────────────────────────

async function enrichCommitHistory(
  job: PipelineJob,
  ref: { owner: string; repo: string },
  nodes: import("@/lib/types").StrictGraphNode[],
): Promise<void> {
  startStage(job, "commit_history");
  job.status = "enriching_commits";
  touch(job);

  try {
    throwIfCancelled(job);
    const { commits, fileCommits, incomplete } = await fetchFullCommitHistory(ref, (processed, total) => {
      setProgress(job, "commit_history", total ? processed / total : 0, `Fetched ${processed} commits`);
      job.commitsProcessed = processed;
      job.totalCommits = total ?? processed;
      touch(job);
    });
    throwIfCancelled(job);

    // Update each node's commit_history with file-specific commits.
    for (const node of nodes) {
      if (!node.file_path) continue;
      const fileSpecific = fileCommits.get(node.file_path);
      if (fileSpecific && fileSpecific.length) {
        node.commit_history = fileSpecific;
      }
    }

    // Author nodes come from the SAME data — created here because fileCommits
    // only exist after this phase (Stage 2 runs before any commit fetch, so
    // authors created there were permanently empty in the live path).
    enrichAuthors(job, nodes, fileCommits);

    const counts = `Fetched ${commits.length} total commits; enriched ${fileCommits.size} files`;
    finishStage(job, "commit_history", incomplete ? `${counts} (incomplete: ${incomplete.code}; ${incomplete.detail})` : counts);
    void notifyIndexUpdate(job);
  } catch (e) {
    if (e instanceof PipelineCancelled || job.cancelRequested) {
      markCancelled(job);
      return;
    }
    finishStage(job, "commit_history", `Commit history fetch failed: ${String(e).slice(0, 100)}`);
  }
}

// ─── Phase 2b: Author enrichment ──────────────────────────────────────────────

const AUTHOR_LIMITS = { maxAuthors: 40, maxAuthoredEdgesPerAuthor: 30 };

/**
 * Appends Author nodes (the ownership layer) after Phase 2 delivers per-file
 * commits. Nodes and edges are wired symmetrically into the existing graph,
 * the transport edge list is extended, and the schema assertion is re-run so
 * the enriched result stays conformant.
 */
export function enrichAuthors(
  job: PipelineJob,
  nodes: import("@/lib/types").StrictGraphNode[],
  fileCommits: Map<string, CommitDetail[]>,
): void {
  if (!fileCommits.size || !job.result) return;

  const authorStats = new Map<string, Map<string, number>>();
  for (const [file, commits] of fileCommits) {
    for (const c of commits) {
      if (!c.author || c.author === "unknown") continue;
      const perFile = authorStats.get(c.author) ?? new Map<string, number>();
      perFile.set(file, (perFile.get(file) ?? 0) + 1);
      authorStats.set(c.author, perFile);
    }
  }
  if (!authorStats.size) return;

  const moduleByPath = new Map(nodes.filter((n) => n.type === "Module").map((n) => [n.file_path as string, n.id]));
  const ranked = [...authorStats.entries()]
    .sort((a, b) => {
      const total = (m: Map<string, number>) => [...m.values()].reduce((x, y) => x + y, 0);
      return total(b[1]) - total(a[1]);
    })
    .slice(0, AUTHOR_LIMITS.maxAuthors);

  const moduleIds = new Set(nodes.map((n) => n.id));
  let added = 0;
  let sequence = job.result.edges.length;

  for (const [author, perFile] of ranked) {
    const authorId = `auth-${author.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x"}`;
    if (moduleIds.has(authorId)) continue;

    const commitCount = [...perFile.values()].reduce((x, y) => x + y, 0);
    nodes.push({
      id: authorId,
      name: author,
      type: "Author",
      file_path: null,
      line_range: null,
      ai_analysis: "",
      commit_history: [],
      direct_dependents: [],
      direct_dependencies: [],
      displayName: author,
      commitCount,
    });
    moduleIds.add(authorId);
    added++;

    const ownedFiles = [...perFile.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, AUTHOR_LIMITS.maxAuthoredEdgesPerAuthor);
    for (const [file] of ownedFiles) {
      const moduleId = moduleByPath.get(file);
      if (!moduleId || !moduleIds.has(moduleId)) continue;
      const authorNode = nodes.find((n) => n.id === authorId)!;
      const moduleNode = nodes.find((n) => n.id === moduleId)!;
      authorNode.direct_dependencies.push({ id: moduleId, name: moduleNode.name, type: moduleNode.type, relationship: "AUTHORED" });
      moduleNode.direct_dependents.push({ id: authorId, name: author, type: "Author", relationship: "AUTHORED" });
      job.result.edges.push({ id: `e${++sequence}`, source: authorId, target: moduleId, label: "AUTHORED", provenance: "extracted" });
    }
  }

  if (added) {
    const violations = assertSchemaConformance(nodes);
    if (violations.length) {
      // Enrichment must never produce a non-conformant result — strip the
      // appended authors if the assertion disagrees (defensive; unreachable).
      console.error(`Author enrichment produced ${violations.length} schema violation(s); rolling back.`);
      for (const violation of violations.slice(0, 3)) console.error(`  - ${violation}`);
      for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        if (node?.type === "Author") {
          const authorId = node.id;
          for (const n of nodes) {
            n.direct_dependencies = n.direct_dependencies.filter((r) => r.id !== authorId);
            n.direct_dependents = n.direct_dependents.filter((r) => r.id !== authorId);
          }
          nodes.splice(i, 1);
        }
      }
      job.result.edges = job.result.edges.filter((e) => e.source.startsWith("auth-") === false);
      return;
    }
    job.result.summary.total_components = nodes.length;
    console.log(`${new Date().toISOString()} pipeline ${job.id} enriched with ${added} author node(s)`);
  }
}

// ─── Phase 3: AI Analysis ─────────────────────────────────────────────────────

async function runAIAnalysis(
  job: PipelineJob,
  nodes: import("@/lib/types").StrictGraphNode[],
  files: Record<string, string>,
): Promise<void> {
  if (job.cancelRequested) {
    markCancelled(job);
    return;
  }
  startStage(job, "ai_analysis");
  job.status = "analyzing";
  touch(job);

  try {
    await runAgenticAnalysis(nodes, files, (done, total) => {
      setProgress(job, "ai_analysis", total ? done / total : 0, `Analyzed ${done}/${total} nodes`);
      job.nodesAnalyzed = done;
      touch(job);
    }, () => job.cancelRequested === true);
    throwIfCancelled(job);
    finishStage(job, "ai_analysis", `Analyzed ${nodes.length} node(s)`);
  } catch (e) {
    if (e instanceof PipelineCancelled || job.cancelRequested) {
      markCancelled(job);
      return;
    }
    finishStage(job, "ai_analysis", `AI analysis incomplete: ${String(e).slice(0, 100)}`);
  }

  job.status = "completed";
  touch(job);
  void notifyIndexUpdate(job);
}
