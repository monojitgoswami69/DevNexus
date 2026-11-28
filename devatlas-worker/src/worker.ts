import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { WORKER_JOB_STATUSES, type WorkerJobStatus } from "../../shared/job-wire";
import type { GraphEmbeddings } from "../../shared/graph-types";
import { cloneGithub, collectRepository, RepositoryError, type Compatibility } from "./repository";
import { buildStaticGraph, type StaticGraph } from "./static-graph";
import { enrichGraph } from "./enrichment";
import { generateGraphEmbeddings, type BatchEmbedder } from "./embeddings";

type Status = WorkerJobStatus;
type Coverage = Awaited<ReturnType<typeof enrichGraph>>;
export type Job = {
  job_id: string;
  index_id?: string;
  run_id?: string;
  repo_url: string;
  status: Status;
  created_at: string;
  updated_at: string;
  progress: { fraction: number };
  error: string | null;
  compatibility?: Compatibility;
  enrichment?: Coverage;
  embeddings?: GraphEmbeddings;
  nodesAnalyzed?: number;
} & Partial<StaticGraph>;

export type Source =
  | { repoUrl: string; githubToken: string | undefined }
  | { localPath: string };

interface Running {
  job: Job;
  controller: AbortController;
  staticReady: Promise<void>;
}

type WorkerOptions = {
  stateDir: string;
  maxActive?: number;
  report?: (job: Job) => Promise<void>;
  embedder?: BatchEmbedder;
};

export const jobIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const terminal = (status: Status) => status === "completed" || status === "failed" || status === "cancelled";
const reportedStatus = (status: Status) => status === "graph_built" || terminal(status);
const jobStatuses: ReadonlySet<string> = new Set(WORKER_JOB_STATUSES);
const interrupted = "Indexing was interrupted by a worker restart.";
const reportAttempts = 3;

function isJob(value: unknown, id: string): value is Job {
  if (!value || typeof value !== "object") return false;
  const job = value as Partial<Job>;
  return job.job_id === id &&
    typeof job.repo_url === "string" &&
    typeof job.status === "string" && jobStatuses.has(job.status) &&
    typeof job.created_at === "string" && typeof job.updated_at === "string" &&
    typeof job.progress?.fraction === "number" &&
    (job.error === null || typeof job.error === "string") &&
    (job.nodes === undefined || Array.isArray(job.nodes)) &&
    (job.edges === undefined || Array.isArray(job.edges));
}

function reportFile(directory: string, id: string) {
  return join(directory, `.reports-${id}.json`);
}

function sourcesFile(directory: string, id: string) {
  return join(directory, `.sources-${id}.json`);
}

function countEnrichedNodes(nodes: readonly { ai_analysis?: string; metadata?: Record<string, unknown> }[]): number {
  let count = 0;
  for (const node of nodes) {
    if (typeof node.ai_analysis === "string" && node.ai_analysis.trim() &&
        typeof node.metadata?.ai_analysis === "object" && node.metadata.ai_analysis !== null) {
      count++;
    }
  }
  return count;
}

function relevantSources(
  nodes: readonly { file_path?: string | null }[],
  files: Readonly<Record<string, string>>,
): Record<string, string> {
  const selected: Record<string, string> = {};
  for (const node of nodes) {
    const path = node.file_path;
    if (!path || path in selected) continue;
    const content = files[path];
    if (content !== undefined) selected[path] = content;
  }
  return selected;
}

export class JobWorker {
  private readonly active = new Map<string, Running>();
  private directory: string;
  private readonly maxActive: number;
  private readonly deliveries = new Map<string, Promise<void>>();
  private readonly deliveryRequested = new Set<string>();
  private readonly outboxLocks = new Map<string, Promise<void>>();

  constructor(private readonly options: WorkerOptions) {
    this.directory = options.stateDir;
    this.maxActive = options.maxActive ?? 3;
  }

  get stateDir() { return this.directory; }

  async initialize() {
    await mkdir(this.directory, { mode: 0o700, recursive: true });
    this.directory = await realpath(this.directory);
    const entries = await readdir(this.directory, { withFileTypes: true });
    const jobIds = new Set<string>();
    const reportIds = new Set<string>();
    const sourceIds = new Set<string>();
    for (const entry of entries) {
      if (/^(?:clone-|\.write-(?:reports-|sources-)?)[0-9a-f-]{36}(?:\.json)?$/.test(entry.name)) {
        await rm(join(this.directory, entry.name), { recursive: true, force: true });
      } else if (entry.isFile() && entry.name.endsWith(".json")) {
        const stem = entry.name.slice(0, -".json".length);
        if (jobIdPattern.test(stem)) jobIds.add(stem);
        if (stem.startsWith(".reports-")) {
          const id = stem.slice(".reports-".length);
          if (jobIdPattern.test(id)) reportIds.add(id);
        }
        if (stem.startsWith(".sources-")) {
          const id = stem.slice(".sources-".length);
          if (jobIdPattern.test(id)) sourceIds.add(id);
        }
      }
    }

    const toResume: Array<{ running: Running; sources: Record<string, string> }> = [];
    for (const id of new Set([...jobIds, ...reportIds])) {
      let job = jobIds.has(id) ? await this.get(id) : undefined;
      const reports = reportIds.has(id) ? await this.readReportsForRecovery(id) : [];
      const latest = reports?.at(-1);
      // A report is written before its job snapshot, so the pending tail can be
      // one transition ahead after an interrupted write.
      if (latest && (!job || (!terminal(job.status) && reportedStatus(latest.status)))) {
        job = latest;
        await this.persist(job);
      }
      if (job && !terminal(job.status)) {
        if (job.nodes && job.edges) {
          const sources = sourceIds.has(id) ? await this.readSources(id) : undefined;
          if (sources && this.active.size < this.maxActive) {
            const analyzed = countEnrichedNodes(job.nodes);
            const total = job.nodes.length;
            job.nodesAnalyzed = analyzed;
            const fraction = total ? 0.65 + 0.34 * (analyzed / total) : 0.65;
            this.transition(job, "analyzing", Math.max(0.65, fraction));
            await this.persist(job);
            const running: Running = {
              job,
              controller: new AbortController(),
              staticReady: Promise.resolve(),
            };
            this.active.set(id, running);
            toResume.push({ running, sources });
          } else {
            const total = job.nodes.length;
            const analyzed = countEnrichedNodes(job.nodes);
            job.enrichment = { total, analyzed, failed: total - analyzed, reason: interrupted };
            job.nodesAnalyzed = analyzed;
            this.transition(job, "completed", 1);
            await this.persistReportedTransition(job);
            if (sourceIds.has(id)) await rm(sourcesFile(this.directory, id), { force: true }).catch(() => {});
          }
        } else {
          this.transition(job, "failed", 0, interrupted);
          await this.persistReportedTransition(job);
          if (sourceIds.has(id)) await rm(sourcesFile(this.directory, id), { force: true }).catch(() => {});
        }
      } else {
        if (sourceIds.has(id)) await rm(sourcesFile(this.directory, id), { force: true }).catch(() => {});
        if (job && this.options.report && (reports === undefined || latest?.status === "graph_built")) {
          // Older workers persisted terminal snapshots before appending reports.
          // If the earlier report is still pending, the terminal one was never sent.
          await this.persistReportedTransition(job);
        } else if (reports?.length && this.options.report) {
          this.scheduleDelivery(id);
        }
      }
    }
    for (const id of sourceIds) {
      if (!jobIds.has(id)) await rm(sourcesFile(this.directory, id), { force: true }).catch(() => {});
    }
    for (const { running, sources } of toResume) {
      void this.resumeEnrichment(running, sources);
    }
  }

  private async readReportsForRecovery(id: string): Promise<Job[] | undefined> {
    try {
      return await this.readReportsLocked(id);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      await rename(reportFile(this.directory, id), join(this.directory, `.corrupt-reports-${id}-${randomUUID()}.json`));
      console.error("Quarantined a damaged indexing callback queue.", id);
      return undefined;
    }
  }

  async get(id: string): Promise<Job | undefined> {
    if (!jobIdPattern.test(id)) return undefined;
    const active = this.active.get(id);
    if (active) return active.job;
    try {
      const value: unknown = JSON.parse(await readFile(join(this.directory, `${id}.json`), "utf8"));
      if (!isJob(value, id)) throw new SyntaxError("Invalid job snapshot.");
      return value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      if (!(error instanceof SyntaxError)) throw error;
      console.error("Ignoring a damaged indexing job snapshot.", id);
      return undefined;
    }
  }

  async start(source: Source, indexId: string | undefined, runId?: string) {
    if (this.active.size >= this.maxActive) return undefined;
    const time = new Date().toISOString();
    const job: Job = {
      job_id: randomUUID(),
      ...(indexId === undefined ? {} : { index_id: indexId }),
      ...(runId === undefined ? {} : { run_id: runId }),
      repo_url: "repoUrl" in source ? source.repoUrl : source.localPath,
      status: "queued",
      created_at: time,
      updated_at: time,
      progress: { fraction: 0 },
      error: null,
    };
    const deferred = Promise.withResolvers<void>();
    const running: Running = {
      job,
      controller: new AbortController(),
      staticReady: deferred.promise,
    };
    this.active.set(job.job_id, running);
    try {
      await this.persist(job);
    } catch (error) {
      this.active.delete(job.job_id);
      throw error;
    }
    const queued = { ...job };
    void this.run(running, source, deferred.resolve);
    return { job: queued, staticReady: running.staticReady };
  }

  cancel(id: string) {
    const running = this.active.get(id);
    if (!running || terminal(running.job.status) || running.controller.signal.aborted) return false;
    running.controller.abort();
    return true;
  }

  private transition(job: Job, status: Status, fraction: number, error: string | null = null) {
    job.status = status;
    job.progress = { fraction };
    job.error = error;
    job.updated_at = new Date().toISOString();
  }

  private async persist(job: Job) {
    const entry = join(this.directory, `${job.job_id}.json`);
    const temp = join(this.directory, `.write-${job.job_id}.json`);
    try {
      await writeFile(temp, JSON.stringify(job), { mode: 0o600, flush: true });
      await rename(temp, entry);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  private async persistSources(id: string, files: Record<string, string>) {
    const entry = sourcesFile(this.directory, id);
    const temp = join(this.directory, `.write-sources-${id}.json`);
    try {
      await writeFile(temp, JSON.stringify(files), { mode: 0o600, flush: true });
      await rename(temp, entry);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  private async readSources(id: string): Promise<Record<string, string> | undefined> {
    try {
      const parsed: unknown = JSON.parse(await readFile(sourcesFile(this.directory, id), "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
      for (const value of Object.values(parsed)) {
        if (typeof value !== "string") return undefined;
      }
      return parsed as Record<string, string>;
    } catch {
      return undefined;
    }
  }

  private async persistReportedTransition(job: Job) {
    if (!this.options.report) {
      await this.persist(job);
      return;
    }
    const queued = await this.withOutboxLock(job.job_id, async () => {
      let reportQueued = false;
      try {
        const reports = (await this.readReportsForRecovery(job.job_id)) ?? [];
        reports.push(job);
        await this.writeReportsLocked(job.job_id, reports);
        reportQueued = true;
      } catch {
        console.error("Unable to queue an indexing status callback.", job.job_id);
      }
      await this.persist(job);
      return reportQueued;
    });
    if (queued) this.scheduleDelivery(job.job_id);
  }

  private scheduleDelivery(id: string) {
    void this.queueDelivery(id).catch(() => {
      console.error("Unable to replay an indexing status callback; it will remain queued.");
    });
  }

  private async withOutboxLock<T>(id: string, action: () => Promise<T>): Promise<T> {
    const previous = this.outboxLocks.get(id) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    this.outboxLocks.set(id, current);
    await previous;
    try {
      return await action();
    } finally {
      release();
      if (this.outboxLocks.get(id) === current) this.outboxLocks.delete(id);
    }
  }

  private queueDelivery(id: string): Promise<void> {
    this.deliveryRequested.add(id);
    const existing = this.deliveries.get(id);
    if (existing) {
      return existing.catch(() => {}).then(async () => {
        if (this.deliveryRequested.delete(id)) await this.queueDelivery(id);
      });
    }
    const delivery = (async () => {
      while (this.deliveryRequested.delete(id)) {
        const retryPending = await this.deliverReports(id);
        if (retryPending) {
          this.deliveryRequested.delete(id);
          return;
        }
      }
    })();
    this.deliveries.set(id, delivery);
    const cleanup = () => {
      if (this.deliveries.get(id) === delivery) this.deliveries.delete(id);
    };
    void delivery.then(cleanup, cleanup);
    return delivery;
  }

  private async deliverReports(id: string): Promise<boolean> {
    const report = this.options.report;
    if (!report) return false;
    while (true) {
      const next = await this.withOutboxLock(id, async () => (await this.readReportsLocked(id))[0]);
      if (!next) return false;
      let delivered = false;
      for (let attempt = 0; attempt < reportAttempts; attempt++) {
        try {
          await report(next);
          delivered = true;
          break;
        } catch {
          if (attempt + 1 < reportAttempts) await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
        }
      }
      if (!delivered) {
        console.error("Unable to deliver an indexing status callback; it will be retried after restart.");
        return true;
      }
      await this.withOutboxLock(id, async () => {
        const reports = await this.readReportsLocked(id);
        const head = reports[0];
        if (!head || head.job_id !== next.job_id || head.status !== next.status || head.updated_at !== next.updated_at) return;
        reports.shift();
        await this.writeReportsLocked(id, reports);
      });
    }
  }

  private async readReportsLocked(id: string): Promise<Job[]> {
    try {
      const reports: unknown = JSON.parse(await readFile(reportFile(this.directory, id), "utf8"));
      if (!Array.isArray(reports) || !reports.every((report) => isJob(report, id) && reportedStatus(report.status))) {
        throw new SyntaxError("Invalid callback queue.");
      }
      return reports;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  private async writeReportsLocked(id: string, reports: Job[]) {
    const file = reportFile(this.directory, id);
    if (!reports.length) {
      await rm(file, { force: true });
      return;
    }
    const temp = join(this.directory, `.write-reports-${id}.json`);
    try {
      await writeFile(temp, JSON.stringify(reports), { mode: 0o600, flush: true });
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  private async run(running: Running, source: Source, staticReady: () => void) {
    const { job, controller } = running;
    const { signal } = controller;
    const clone = "repoUrl" in source ? join(this.directory, `clone-${job.job_id}`) : undefined;
    const directory = "localPath" in source ? source.localPath : clone!;
    try {
      this.transition(job, "running", 0.1);
      await this.persist(job);
      if ("repoUrl" in source) {
        await cloneGithub(source.repoUrl, directory, source.githubToken, signal);
        source.githubToken = undefined;
      }
      const collected = await collectRepository(directory, signal, this.directory);
      job.compatibility = collected.compatibility;
      const graph = await buildStaticGraph(directory, collected, job.repo_url, basename(job.repo_url), signal,
        (fraction) => { job.progress = { fraction }; });
      signal.throwIfAborted();
      Object.assign(job, graph);
      this.transition(job, "graph_built", 0.6);
      await this.persistReportedTransition(job);
      staticReady();
      await this.persistSources(job.job_id, relevantSources(graph.nodes, collected.files)).catch(() => {});
      await this.runEnrichment(running, collected.files, false);
    } catch (error) {
      const message = error instanceof RepositoryError ? error.message : "Unable to complete static repository indexing.";
      if (signal.aborted) {
        this.transition(job, "cancelled", 0, "Indexing cancelled by user.");
        if (job.nodes && job.edges) {
          const total = job.nodes.length;
          const analyzed = countEnrichedNodes(job.nodes);
          job.enrichment = {
            total,
            analyzed,
            failed: total - analyzed,
            reason: "Indexing cancelled by user. The static graph is available.",
          };
          job.nodesAnalyzed = analyzed;
        }
      } else this.transition(job, "failed", 0, message);
      try {
        await this.persistReportedTransition(job);
      } catch {
        console.error("Unable to persist the indexing failure.");
      }
    } finally {
      staticReady();
      if (clone) await rm(clone, { recursive: true, force: true }).catch(() => {});
      await rm(sourcesFile(this.directory, job.job_id), { force: true }).catch(() => {});
      this.active.delete(job.job_id);
    }
  }

  private async resumeEnrichment(running: Running, files: Record<string, string>) {
    try {
      await this.runEnrichment(running, files, true);
    } catch {
      console.error("Unable to resume indexing enrichment.", running.job.job_id);
    } finally {
      await rm(sourcesFile(this.directory, running.job.job_id), { force: true }).catch(() => {});
      this.active.delete(running.job.job_id);
    }
  }

  private async runEnrichment(
    running: Running,
    files: ReadonlyMap<string, string> | Readonly<Record<string, string>>,
    skipEnriched: boolean,
  ) {
    const { job, controller } = running;
    const { signal } = controller;
    if (!job.nodes || !job.edges) return;
    this.transition(job, "analyzing", Math.max(0.65, job.progress.fraction));
    const enriched = structuredClone({ nodes: job.nodes, edges: job.edges });
    let checkpointQueue = Promise.resolve();
    let lastCheckpointAt = 0;
    const scheduleCheckpoint = () => {
      const now = Date.now();
      if (now - lastCheckpointAt < 1000) return;
      lastCheckpointAt = now;
      const snapshot = structuredClone(enriched);
      checkpointQueue = checkpointQueue.then(async () => {
        if (signal.aborted || terminal(job.status)) return;
        Object.assign(job, snapshot);
        await this.persist(job);
      }).catch(() => {});
    };

    try {
      let coverage: Coverage;
      try {
        coverage = await enrichGraph(enriched, {
          files,
          signal,
          skipEnriched,
          onProgress: (done, total, analyzed) => {
            job.nodesAnalyzed = analyzed;
            job.progress = { fraction: 0.65 + 0.34 * (total ? done / total : 0) };
          },
          onCheckpoint: scheduleCheckpoint,
        });
        signal.throwIfAborted();
        await checkpointQueue;
        Object.assign(job, enriched);
      } catch {
        signal.throwIfAborted();
        await checkpointQueue;
        Object.assign(job, enriched);
        const total = enriched.nodes.length;
        const analyzed = countEnrichedNodes(enriched.nodes);
        coverage = {
          total,
          analyzed,
          failed: total - analyzed,
          reason: "Model enrichment was interrupted. The static graph is available.",
        };
      }
      job.enrichment = coverage;
      job.nodesAnalyzed = coverage.analyzed;
      const embeddings = await generateGraphEmbeddings(enriched, {
        signal,
        ...(this.options.embedder ? { embedder: this.options.embedder } : {}),
      });
      signal.throwIfAborted();
      if (embeddings) job.embeddings = embeddings;
      await rm(sourcesFile(this.directory, job.job_id), { force: true }).catch(() => {});
      this.transition(job, "completed", 1);
      await this.persistReportedTransition(job);
    } catch {
      await checkpointQueue;
      if (!signal.aborted) throw new Error("Unexpected enrichment termination");
      Object.assign(job, enriched);
      const total = enriched.nodes.length;
      const analyzed = countEnrichedNodes(enriched.nodes);
      this.transition(job, "cancelled", 0, "Indexing cancelled by user.");
      job.enrichment = {
        total,
        analyzed,
        failed: total - analyzed,
        reason: "Indexing cancelled by user. The static graph is available.",
      };
      job.nodesAnalyzed = analyzed;
      await this.persistReportedTransition(job);
    }
  }
}
