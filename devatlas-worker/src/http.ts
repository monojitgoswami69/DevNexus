import { compactGraph } from "../../shared/compact-graph";
import { INTERNAL_SECRET_HEADER, SNAPSHOT_STATIC_PARAM } from "../../shared/job-wire";
import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { JobWorker, type Job, type Source } from "./worker";
import { normalizeGithubUrl, normalizeLocalPath } from "./repository";

interface ServerOptions {
  token?: string;
  allowLocal?: boolean;
}

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function respond(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

function authorized(req: IncomingMessage, token: string | undefined) {
  const loopback = req.socket.remoteAddress === "127.0.0.1" || req.socket.remoteAddress === "::1" ||
    req.socket.remoteAddress === "::ffff:127.0.0.1";
  if (!token) return loopback && process.env.NODE_ENV !== "production";
  const supplied = Buffer.from(req.headers.authorization ?? "");
  const expected = Buffer.from(`Bearer ${token}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const maxSize = 16_384;
  if (Number(req.headers["content-length"]) > maxSize) {
    req.resume();
    throw new RequestError(413, "Analysis request is too large.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  // Keep the socket open long enough to return the 413 response.
  for await (const data of req.iterator({ destroyOnReturn: false })) {
    size += data.length;
    if (size > maxSize) {
      req.resume();
      throw new RequestError(413, "Analysis request is too large.");
    }
    chunks.push(data);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* Return the same error for malformed JSON and non-objects. */ }
  throw new RequestError(400, "Expected a JSON object.");
}

function indexId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.length > 0 && value.length <= 200) return value;
  throw new RequestError(400, "Invalid index_id.");
}

export function workerServer(worker: JobWorker, options: ServerOptions) {
  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (req, res) => {
    void route(req, res).catch((error) => {
      if (error instanceof RequestError) {
        respond(res, error.status, { error: error.message });
      } else {
        console.error("Unable to serve an indexing request.");
        respond(res, 500, { error: "Unable to serve the indexing request." });
      }
    });
  });

  async function route(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && (url.pathname === "/api/health" || url.pathname === "/health")) {
      respond(res, 200, { status: "ok", service: "devatlas-worker" });
      return;
    }
    if (!authorized(req, options.token)) throw new RequestError(401, "Unauthorized");

    if (url.pathname === "/api/analyze" && req.method === "POST") {
      const data = await body(req);
      const index = indexId(data.index_id);
      if (data.wait !== undefined && typeof data.wait !== "boolean") throw new RequestError(400, "Invalid wait flag.");
      let source: Source;
      if (data.local_path !== undefined) {
        if (!options.allowLocal) throw new RequestError(403, "Local-directory indexing is disabled.");
        if (data.repo_url !== undefined || data.github_token !== undefined) throw new RequestError(400, "Choose one repository source.");
        const local = await normalizeLocalPath(data.local_path, worker.stateDir);
        if (!local) throw new RequestError(400, "Choose a readable absolute repository directory.");
        source = { localPath: local };
      } else {
        const repoUrl = normalizeGithubUrl(data.repo_url);
        if (!repoUrl) throw new RequestError(400, "A valid GitHub repository URL is required.");
        const token = data.github_token;
        if (token !== undefined && (typeof token !== "string" || !/^[a-z0-9_]{1,4096}$/i.test(token))) {
          throw new RequestError(400, "Invalid GitHub credential.");
        }
        source = { repoUrl, githubToken: token };
        delete data.github_token;
      }
      const runId = indexId(data.run_id);
      const started = await worker.start(source, index, runId);
      if (!started) throw new RequestError(429, "The indexing worker is at capacity. Try again shortly.");
      if (data.wait) {
        await started.staticReady;
        const job = await worker.get(started.job.job_id);
        respond(res, job?.status === "failed" ? 422 : 200, job);
        return;
      }
      respond(res, 202, { ...started.job, poll: `/api/analyze?job_id=${started.job.job_id}` });
      return;
    }

    if (url.pathname === "/api/analyze" && req.method === "GET") {
      const id = url.searchParams.get("job_id");
      if (!id) throw new RequestError(400, "job_id is required.");
      const job = await worker.get(id);
      const index = url.searchParams.get("index_id");
      if (!job || (index !== null && index !== job.index_id)) throw new RequestError(404, "Analysis job not found.");
      const { nodes, edges, reports: _reports, framework_by_file: _frameworks, ...status } = job;
      const recoverStatic = job.status === "analyzing" && url.searchParams.get("snapshot") === SNAPSHOT_STATIC_PARAM;
      const snapshot = (recoverStatic || job.status === "graph_built" || job.status === "completed" || job.status === "cancelled") && nodes && edges;
      respond(res, 200, snapshot ? compactGraph({
        ...status, nodes, edges, ...(recoverStatic ? { snapshot_phase: SNAPSHOT_STATIC_PARAM } : {}),
      }) : status);
      return;
    }

    const cancel = /^\/api\/analyze\/([\da-f-]+)\/cancel$/.exec(url.pathname);
    if (req.method === "POST" && cancel?.[1]) {
      const data = await body(req);
      const index = indexId(data.index_id);
      const job = await worker.get(cancel[1]);
      const runId = indexId(data.run_id);
      if (!job || (index !== undefined && index !== job.index_id) || (runId !== undefined && runId !== job.run_id)) throw new RequestError(404, "Analysis job not found.");
      if (!worker.cancel(job.job_id)) throw new RequestError(409, "Analysis job is already finished.");
      respond(res, 200, { job_id: job.job_id, status: "cancel_requested" });
      return;
    }
    throw new RequestError(404, "Endpoint not found.");
  }
}

export function indexCallback(frontend: string, secret: string) {
  return async (job: Job) => {
    if (!job.index_id) return;
    const endpoint = new URL(`/api/indexes/${encodeURIComponent(job.index_id)}/pipeline`, frontend);
    const graph = (job.status === "graph_built" || job.status === "completed" || job.status === "cancelled") && job.nodes && job.edges ? compactGraph({
      nodes: job.nodes,
      edges: job.edges,
      truncations: job.truncations,
      enrichment: job.enrichment,
      compatibility: job.compatibility,
    }) : undefined;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", [INTERNAL_SECRET_HEADER]: secret },
      body: JSON.stringify({
        job_id: job.job_id,
        run_id: job.run_id,
        status: job.status,
        progress: Math.round(job.progress.fraction * 100),
        ...(job.summary ? { nodesCount: `${job.summary.total_components} Nodes • ${job.summary.functions} Functions` } : {}),
        errorMessage: job.error,
        graph,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        console.error(`Index callback permanently rejected (${res.status}); dropping delivery.`);
        return;
      }
      throw new Error(`Index callback returned ${res.status}.`);
    }
  };
}
