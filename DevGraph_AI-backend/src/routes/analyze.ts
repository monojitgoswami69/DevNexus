/**
 * POST /api/analyze      — start an indexing job, returns { job_id }
 * GET  /api/analyze       — list jobs
 * GET  /api/analyze?job_id=... — poll job status and result
 *
 * The pipeline makes many sequential Gemini calls, so it runs as a background
 * job rather than inside the request.
 */

import { Router } from "express";
import { cancelJob, countActiveJobs, createJob, getJob, listJobs, MAX_ACTIVE_JOBS, runPipeline } from "@/lib/pipeline/orchestrator";
import { isLocalAnalysisEnabled, parseGithubUrl, parseLocalPath } from "@/lib/pipeline/repo-fetch";
import type { PipelineJob } from "@/lib/pipeline/types";

export const analyzeRouter = Router();

/**
 * Bearer auth via BACKEND_API_TOKEN. Fails CLOSED in production: an open
 * analysis API lets anyone on the internet spawn git clones and burn pipeline
 * resources. Local development without the token stays convenient.
 */
function authorized(req: { header(name: string): string | undefined }): boolean {
  const expected = process.env.BACKEND_API_TOKEN;
  if (expected) return req.header("authorization") === `Bearer ${expected}`;
  // A local instance (`devgraph serve`) binds to 127.0.0.1 and is the user's
  // own machine — no service-to-service token there.
  if (process.env.DEVGRAPH_LOCAL === "1") return true;
  return process.env.NODE_ENV !== "production";
}

analyzeRouter.post("/:jobId/cancel", (req, res) => {
  if (!authorized(req)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const job = getJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Analysis job not found." });
    return;
  }
  const body: unknown = req.body ?? {};
  if (typeof body !== 'object' || body === null || Array.isArray(body) ||
      ('index_id' in body && typeof body.index_id !== 'string')) {
    res.status(400).json({ error: 'Invalid cancellation request.' });
    return;
  }
  if (('index_id' in body && body.index_id !== job.indexId) || ('run_id' in body && body.run_id !== job.runId)) {
    res.status(403).json({ error: "Job does not belong to this index." });
    return;
  }
  if (!cancelJob(job.id)) {
    res.status(409).json({ error: "Analysis job is already finished." });
    return;
  }
  res.json({ job_id: job.id, status: "cancel_requested" });
});

analyzeRouter.post("/", async (req, res) => {
  if (!authorized(req)) {
    res.status(401).json({
      error: process.env.NODE_ENV === "production" && !process.env.BACKEND_API_TOKEN
        ? "Unauthorized: BACKEND_API_TOKEN is not configured on the backend."
        : "Unauthorized",
    });
    return;
  }
  const body: unknown = req.body ?? {};
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    res.status(400).json({ error: 'Expected a JSON object.' });
    return;
  }
  const repoUrl = 'repo_url' in body ? body.repo_url : undefined;
  const localPath = 'local_path' in body ? body.local_path : undefined;
  const wait = 'wait' in body ? body.wait : undefined;
  const indexId = 'index_id' in body ? body.index_id : undefined;
  const runId = 'run_id' in body ? body.run_id : undefined;
  if ((localPath !== undefined && typeof localPath !== 'string') ||
      (runId !== undefined && (typeof runId !== 'string' || !runId || runId.length > 200)) ||
      (wait !== undefined && typeof wait !== 'boolean') ||
      (indexId !== undefined && (typeof indexId !== 'string' || indexId.length > 200))) {
    res.status(400).json({ error: 'Invalid analysis request fields.' });
    return;
  }

  // Concurrency guard — each job clones a repo and walks it, so an unbounded
  // fan-out of simultaneous pipelines exhausts disk and CPU.
  if (countActiveJobs() >= MAX_ACTIVE_JOBS) {
    res.status(429).json({ error: "The analysis service is at capacity. Try again shortly." });
    return;
  }

  let job;
  if (localPath !== undefined) {
    // Native local-directory analysis. Gated: enabled by default outside
    // production, requires DEVGRAPH_LOCAL_ANALYSIS=1 in production.
    if (!isLocalAnalysisEnabled()) {
      res.status(403).json({ error: "Local-directory analysis is disabled. Set DEVGRAPH_LOCAL_ANALYSIS=1 to enable it." });
      return;
    }
    const resolved = parseLocalPath(localPath);
    if (!resolved) {
      res.status(400).json({ error: `'${localPath}' is not a readable directory.` });
      return;
    }
    job = createJob(resolved, typeof indexId === "string" ? indexId : undefined, resolved);
  } else {
    if (!repoUrl || typeof repoUrl !== "string") {
      res.status(400).json({ error: "repo_url or local_path is required." });
      return;
    }
    if (!parseGithubUrl(repoUrl)) {
      res.status(400).json({ error: `'${repoUrl}' is not a recognisable GitHub repository URL.` });
      return;
    }
    job = createJob(repoUrl, typeof indexId === "string" ? indexId : undefined);
  }

  if (typeof runId === "string") job.runId = runId;

  if (wait === true) {
    await runPipeline(job);
    res.status(job.status === "failed" ? 500 : 200).json(serialiseJob(job));
    return;
  }

  void runPipeline(job);

  res.status(202).json({
    job_id: job.id,
    run_id: job.runId,
    status: job.status,
    repo_url: job.repoUrl,
    poll: `/api/analyze?job_id=${job.id}`,
    stages: job.stages,
  });
});

analyzeRouter.get("/", (req, res) => {
  if (!authorized(req)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const jobId = req.query.job_id;
  if (jobId !== undefined && typeof jobId !== 'string') {
    res.status(400).json({ error: 'job_id must be a string.' });
    return;
  }

  if (!jobId) {
    res.json({
      jobs: listJobs().map((j) => ({
        job_id: j.id,
        status: j.status,
        repo_url: j.repoUrl,
        created_at: j.createdAt,
        updated_at: j.updatedAt,
      })),
    });
    return;
  }

  const job = getJob(jobId);
  if (!job) {
    res.status(404).json({
      error: `No job with id '${jobId}'. Jobs are kept in memory and expire after one hour.`,
    });
    return;
  }

  res.json(serialiseJob(job));
});

function serialiseJob(job: PipelineJob) {
  const completed = job.stages.filter(
    (s) => s.status === "done" || s.status === "skipped",
  ).length;

  return {
    ...(job.result ?? {}),
    result_status: job.result?.status,
    job_id: job.id,
    run_id: job.runId,
    index_id: job.indexId,
    status: job.status,
    repo_url: job.repoUrl,
    created_at: job.createdAt,
    updated_at: job.updatedAt,
    commitsProcessed: job.commitsProcessed,
    totalCommits: job.totalCommits,
    nodesAnalyzed: job.nodesAnalyzed,
    progress: {
      completed_stages: completed,
      total_stages: job.stages.length,
      fraction: job.stages.length ? completed / job.stages.length : 0,
    },
    stages: job.stages,
    error: job.error,
  };
}
