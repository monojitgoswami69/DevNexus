import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { repo } from "@/lib/repo";
import { ensureAccount } from "@/lib/accounts";
import { pipelineRevision } from "@/lib/pipelineStatus";
import { rateLimit } from "@/lib/rateLimit";
import { readJsonObject } from "@/lib/jsonBody";
import { isJobPayload } from "@/lib/jobContract";
import { errorText } from "@/lib/wire";
import { parseRepoInput } from "@/lib/repoUrl";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { BACKEND_URL, getJobStatus, respondToJob } from "./job-status";

export async function POST(req: NextRequest) {
  // Auth required — prevents unauthenticated users from triggering indexing jobs
  const session = await getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = await readJsonObject(req);
  if (!body) {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const repoUrl = body.repo_url;
  const localPath = body.local_path;
  if ((!repoUrl || typeof repoUrl !== "string") && (!localPath || typeof localPath !== "string")) {
    return NextResponse.json({ error: "repo_url or local_path is required." }, { status: 400 });
  }
  const indexId = body.index_id;
  if (!indexId || typeof indexId !== "string" || indexId.length > 200) {
    return NextResponse.json({ error: "index_id is required." }, { status: 400 });
  }
  // Best-effort per-user throttle: each accepted start costs a backend job slot.
  if (!rateLimit(`analyze-start:${session.user.id ?? (session.user as { githubId?: number }).githubId}`, 6, 10 * 60_000).allowed) {
    return NextResponse.json(
      { error: "Too many indexing runs started. Wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": "600" } },
    );
  }

  const runId = randomUUID();
  let source: { repo_url: string; github_token?: string } | { local_path: string };
  let owner: Awaited<ReturnType<typeof ensureAccount>>;
  try {
    const user = await ensureAccount(session as { user?: unknown });
    const owned = await repo.getIndexSummary(indexId);
    if (!owned || owned.userId !== user.id) return NextResponse.json({ error: "Index not found." }, { status: 404 });
    if (owned.repoName.startsWith("DEMO GRAPH")) {
      return NextResponse.json({ error: "The synthetic demo graph is read-only." }, { status: 409 });
    }

    const input = parseRepoInput(owned.repoUrl);
    const requested = parseRepoInput(typeof localPath === "string" && localPath ? localPath : String(repoUrl));
    if (!input || !requested || input.kind !== requested.kind ||
      (input.kind === "github" && requested.kind === "github" && input.url.toLowerCase() !== requested.url.toLowerCase()) ||
      (input.kind === "local" && requested.kind === "local" && input.path !== requested.path)) {
      return NextResponse.json({ error: "Analysis source must match the index repository." }, { status: 400 });
    }
    owner = user;
    if (input.kind === "github") {
      source = { repo_url: input.url };
      if (user.githubToken) {
        const backend = new URL(BACKEND_URL);
        const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(backend.hostname);
        if (!process.env.BACKEND_API_TOKEN || (backend.protocol !== 'https:' && !(backend.protocol === 'http:' && loopback))) {
          return NextResponse.json({ error: "GitHub indexing requires an authenticated analyzer on HTTPS or loopback." }, { status: 503 });
        }
        source.github_token = user.githubToken;
      }
    } else {
      source = { local_path: input.path.startsWith('~/') ? resolve(homedir(), input.path.slice(2)) : input.path };
    }

    // A new run owns the status transition. The browser can observe it, but it
    // cannot forge status/progress values through the generic PATCH endpoint.
    // The previous graph snapshot is deliberately PRESERVED here: wiping it
    // before dispatch meant a failed or unreachable re-index destroyed the
    // last good graph. It is overwritten when the new run reaches graph_built.
    await repo.updateIndex(indexId, {
      analysisJobId: null,
      analysisRunId: runId,
      analysisRevision: 0,
      status: "Queued",
      progress: 15,
      nodesCount: "Calculating...",
      errorMessage: null,
      updatedAt: new Date(),
    });
  } catch (error) {
    console.error("Analysis index preparation error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to prepare the index." }, { status: 500 });
  }

  // Proxy to backend — forward errors, don't mask them. `wait` is stripped:
  // a client-forced synchronous pipeline would hold a serverless function
  // open for the entire run.
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (process.env.BACKEND_API_TOKEN) headers.Authorization = `Bearer ${process.env.BACKEND_API_TOKEN}`;
    const res = await fetch(`${BACKEND_URL}/api/analyze`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...source, index_id: indexId, run_id: runId }),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });

    if (res.ok || res.status === 202) {
      const data: unknown = await res.json();
      if (!isJobPayload(data) || data.run_id !== runId || (data.index_id !== undefined && data.index_id !== indexId)) {
        const message = 'Invalid analysis job response.';
        await repo.updateIndexForRun(indexId, runId, pipelineRevision("failed", 0), { status: "Failed", progress: 0, errorMessage: message, updatedAt: new Date() });
        return NextResponse.json({ error: message }, { status: 502 });
      }
      const accepted = await repo.updateIndexForRun(indexId, runId, null, { analysisJobId: data.job_id });
      if (!accepted) {
        void fetch(`${BACKEND_URL}/api/analyze/${encodeURIComponent(data.job_id)}/cancel`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ index_id: indexId, run_id: runId }),
          redirect: 'error',
          signal: AbortSignal.timeout(3_000),
        }).catch(() => {});
        return NextResponse.json({ error: "This analysis run has been superseded." }, { status: 409 });
      }
      return await respondToJob(indexId, data, res.status, owner.id);
    }

    // Backend returned an error — forward it to the client
    const message = errorText(await res.json().catch(() => null), `Backend error (${res.status})`);
    try {
      await repo.updateIndexForRun(indexId, runId, pipelineRevision("failed", 0), {
        status: "Failed",
        progress: 0,
        errorMessage: message,
        updatedAt: new Date(),
      });
    } catch { /* preserve the backend error response */ }
    return NextResponse.json(
      { error: message },
      { status: res.status },
    );
  } catch {
    try {
      await repo.updateIndexForRun(indexId, runId, pipelineRevision("failed", 0), {
        status: "Failed", progress: 0, errorMessage: "Analysis backend is not running.", updatedAt: new Date(),
      });
    } catch { /* keep the original availability error */ }
    // Backend truly unreachable
    return NextResponse.json(
      { error: "Analysis backend is not running. Start the indexing worker and check BACKEND_API_URL." },
      { status: 503 },
    );
  }
}

export async function GET(req: NextRequest) {
  // Auth required for polling job status
  const session = await getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const jobId = req.nextUrl.searchParams.get("job_id");
  const indexId = req.nextUrl.searchParams.get("index_id");

  if (!jobId) {
    return NextResponse.json({ error: "job_id parameter is required." }, { status: 400 });
  }

  try {
    const user = await ensureAccount(session as { user?: unknown });

    return await getJobStatus({
      jobId,
      indexId,
      userId: user.id,
      statusOnly: req.nextUrl.searchParams.get("view") === "status",
      signal: req.signal,
    });
  } catch (error) {
    console.error("Analysis poll error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to poll job status." }, { status: 500 });
  }
}
