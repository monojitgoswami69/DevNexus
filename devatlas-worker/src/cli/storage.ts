import { createHash } from "node:crypto";
import { open, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { compactGraph } from "../../../shared/compact-graph";
import type { GraphData, GraphEmbeddings, GraphNode } from "../../../shared/graph-types";
import { parseGraphData } from "../../../shared/graph-validation";

export const PROJECT_STORAGE_DIR = ".devatlas";

export interface ProjectMeta {
  version: 1;
  graphId: string;
  sourceId?: string;
  projectName: string;
  analyzedAt: string;
  nodeCount: number;
  edgeCount: number;
  summary: { functions: number; endpoints: number };
}

export interface SavedEmbeddings {
  version: 1;
  graphId: string;
  model: string;
  dims: number;
  updatedAt: string;
  vectors: Record<string, number[]>;
}

export type SavedNodeAnalysis = NonNullable<GraphNode["metadata"]>["ai_analysis"];

export interface SavedEnrichmentEntry {
  ai_analysis: string;
  metadata_ai_analysis?: SavedNodeAnalysis;
}

export interface SavedEnrichment {
  version: 1;
  graphId: string;
  updatedAt: string;
  enrichment: { total: number; analyzed: number; failed: number; reason?: string };
  entries: Record<string, SavedEnrichmentEntry>;
}

export type StepState = "complete" | "partial" | "stale" | "missing";

export interface ProjectStatus {
  projectDir: string;
  analyzed: {
    state: "complete" | "missing";
    graphId?: string;
    projectName?: string;
    analyzedAt?: string;
    nodeCount?: number;
    edgeCount?: number;
  };
  embedded: {
    state: StepState;
    covered: number;
    total: number;
    model?: string;
    dims?: number;
  };
  enriched: {
    state: StepState;
    analyzed: number;
    total: number;
    failed: number;
    reason?: string;
  };
}

export function resolveProjectDir(target = "."): string {
  if (target === "~") return homedir();
  if (target.startsWith("~/")) return join(homedir(), target.slice(2));
  return resolve(target);
}

export async function canonicalProjectDir(target = "."): Promise<string> {
  const expanded = resolveProjectDir(target);
  return await realpath(expanded).catch(() => expanded);
}

export function storageDirFor(projectDir: string): string {
  return join(projectDir, PROJECT_STORAGE_DIR);
}

export function computeSourceId(files: Readonly<Record<string, string>>): string {
  const hash = createHash("sha256");
  for (const path of Object.keys(files).sort()) {
    const body = files[path]!;
    hash.update(JSON.stringify(path));
    hash.update(createHash("sha256").update(body).digest());
  }
  return hash.digest("hex");
}

function computeGraphId(graph: Pick<GraphData, "nodes" | "edges">, sourceId: string): string {
  const nodes = [...graph.nodes]
    .map((n) => [n.id, n.name, n.type, n.file_path ?? "", n.line_range?.start ?? 0, n.line_range?.end ?? 0])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const edges = [...graph.edges]
    .map((e) => [e.source, e.target, e.label])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])) || String(a[2]).localeCompare(String(b[2])));
  return createHash("sha256").update(JSON.stringify({ sourceId, nodes, edges })).digest("hex");
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const dir = join(filePath, "..");
  await mkdir(dir, { recursive: true });
  // Keep generated state out of Git in the target project without editing its root rules.
  try {
    await writeFile(join(dir, ".gitignore"), "# Local DevAtlas analysis artifacts\n/*\n", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const body = `${JSON.stringify(value, null, 2)}\n`;
  let handle;
  try {
    handle = await open(tempPath, "w", 0o600);
    await handle.writeFile(body, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(tempPath, filePath);
  } catch (error) {
    await handle?.close().catch(() => {});
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function readJsonSafe(filePath: string): Promise<unknown> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function isMeta(v: unknown): v is ProjectMeta {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    && (v as ProjectMeta).version === 1
    && typeof (v as ProjectMeta).graphId === "string"
    && ((v as ProjectMeta).sourceId === undefined || typeof (v as ProjectMeta).sourceId === "string")
    && typeof (v as ProjectMeta).projectName === "string"
    && typeof (v as ProjectMeta).analyzedAt === "string"
    && typeof (v as ProjectMeta).nodeCount === "number"
    && typeof (v as ProjectMeta).edgeCount === "number";
}

function isSavedEmbeddings(v: unknown): v is SavedEmbeddings {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    && (v as SavedEmbeddings).version === 1
    && typeof (v as SavedEmbeddings).graphId === "string"
    && typeof (v as SavedEmbeddings).model === "string"
    && typeof (v as SavedEmbeddings).dims === "number"
    && typeof (v as SavedEmbeddings).vectors === "object" && (v as SavedEmbeddings).vectors !== null;
}

function isSavedEnrichment(v: unknown): v is SavedEnrichment {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    && (v as SavedEnrichment).version === 1
    && typeof (v as SavedEnrichment).graphId === "string"
    && typeof (v as SavedEnrichment).enrichment === "object" && (v as SavedEnrichment).enrichment !== null
    && typeof (v as SavedEnrichment).entries === "object" && (v as SavedEnrichment).entries !== null;
}

export async function saveStaticGraph(
  projectDir: string,
  graph: GraphData,
  summary: { functions: number; endpoints: number },
  sourceId: string,
  projectName = basename(projectDir),
): Promise<ProjectMeta> {
  const storage = storageDirFor(projectDir);
  const graphId = computeGraphId(graph, sourceId);
  const previousMetaRaw = await readJsonSafe(join(storage, "meta.json"));
  const previousGraphId = isMeta(previousMetaRaw) ? previousMetaRaw.graphId : undefined;

  const compacted = compactGraph({
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node, ai_analysis: "" })),
    enrichment: undefined,
    embeddings: undefined,
  });
  await writeJsonAtomic(join(storage, "graph.json"), compacted);

  const meta: ProjectMeta = {
    version: 1,
    graphId,
    sourceId,
    projectName,
    analyzedAt: new Date().toISOString(),
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    summary,
  };
  await writeJsonAtomic(join(storage, "meta.json"), meta);

  if (previousGraphId && previousGraphId !== graphId) {
    await invalidateDownstreamIfStale(storage, graphId);
  }
  return meta;
}

async function invalidateDownstreamIfStale(storage: string, currentGraphId: string): Promise<void> {
  const emb = await readJsonSafe(join(storage, "embeddings.json"));
  if (isSavedEmbeddings(emb) && emb.graphId !== currentGraphId) {
    await rm(join(storage, "embeddings.json"), { force: true }).catch(() => {});
  }
  const enr = await readJsonSafe(join(storage, "enrichment.json"));
  if (isSavedEnrichment(enr) && enr.graphId !== currentGraphId) {
    await rm(join(storage, "enrichment.json"), { force: true }).catch(() => {});
  }
}

export async function saveEmbeddings(projectDir: string, graphId: string, embeddings: GraphEmbeddings): Promise<void> {
  const payload: SavedEmbeddings = {
    version: 1,
    graphId,
    model: embeddings.model,
    dims: embeddings.dims,
    updatedAt: new Date().toISOString(),
    vectors: embeddings.vectors,
  };
  await writeJsonAtomic(join(storageDirFor(projectDir), "embeddings.json"), payload);
}

export async function saveEnrichmentSnapshot(
  projectDir: string,
  graphId: string,
  graph: Pick<GraphData, "nodes">,
  enrichment: { total: number; analyzed: number; failed: number; reason?: string },
): Promise<void> {
  const entries: Record<string, SavedEnrichmentEntry> = Object.create(null) as Record<string, SavedEnrichmentEntry>;
  for (const node of graph.nodes) {
    if (typeof node.ai_analysis === "string" && node.ai_analysis.trim()) {
      entries[node.id] = {
        ai_analysis: node.ai_analysis,
        ...(node.metadata?.ai_analysis !== undefined ? { metadata_ai_analysis: node.metadata.ai_analysis } : {}),
      };
    }
  }
  const payload: SavedEnrichment = {
    version: 1,
    graphId,
    updatedAt: new Date().toISOString(),
    enrichment,
    entries,
  };
  await writeJsonAtomic(join(storageDirFor(projectDir), "enrichment.json"), payload);
}

export async function inspectProjectStatus(projectDir: string): Promise<ProjectStatus> {
  const storage = storageDirFor(projectDir);
  const [metaRaw, graphRaw, embRaw, enrRaw] = await Promise.all([
    readJsonSafe(join(storage, "meta.json")),
    readJsonSafe(join(storage, "graph.json")),
    readJsonSafe(join(storage, "embeddings.json")),
    readJsonSafe(join(storage, "enrichment.json")),
  ]);

  let validGraph = false;
  if (graphRaw) {
    try {
      parseGraphData(graphRaw);
      validGraph = true;
    } catch {
      validGraph = false;
    }
  }

  if (!isMeta(metaRaw) || !validGraph) {
    return {
      projectDir,
      analyzed: { state: "missing" },
      embedded: { state: "missing", covered: 0, total: 0 },
      enriched: { state: "missing", analyzed: 0, total: 0, failed: 0 },
    };
  }

  const total = metaRaw.nodeCount;
  let embedded: ProjectStatus["embedded"] = { state: "missing", covered: 0, total };
  if (isSavedEmbeddings(embRaw)) {
    const covered = Object.keys(embRaw.vectors).length;
    if (embRaw.graphId !== metaRaw.graphId) {
      embedded = { state: "stale", covered, total, model: embRaw.model, dims: embRaw.dims };
    } else if (total > 0 && covered >= total) {
      embedded = { state: "complete", covered, total, model: embRaw.model, dims: embRaw.dims };
    } else if (covered > 0) {
      embedded = { state: "partial", covered, total, model: embRaw.model, dims: embRaw.dims };
    }
  }

  let enriched: ProjectStatus["enriched"] = { state: "missing", analyzed: 0, total, failed: 0 };
  if (isSavedEnrichment(enrRaw)) {
    const { analyzed, failed, reason } = enrRaw.enrichment;
    const enrTotal = enrRaw.enrichment.total || total;
    if (enrRaw.graphId !== metaRaw.graphId) {
      enriched = { state: "stale", analyzed, total: enrTotal, failed, ...(reason ? { reason } : {}) };
    } else if (enrTotal > 0 && analyzed >= enrTotal && failed === 0) {
      enriched = { state: "complete", analyzed, total: enrTotal, failed };
    } else if (analyzed > 0 || failed > 0 || reason) {
      enriched = { state: "partial", analyzed, total: enrTotal, failed, ...(reason ? { reason } : {}) };
    }
  }

  return {
    projectDir,
    analyzed: {
      state: "complete",
      graphId: metaRaw.graphId,
      projectName: metaRaw.projectName,
      analyzedAt: metaRaw.analyzedAt,
      nodeCount: metaRaw.nodeCount,
      edgeCount: metaRaw.edgeCount,
    },
    embedded,
    enriched,
  };
}

export async function loadSavedProject(projectDir: string): Promise<{
  projectDir: string;
  meta: ProjectMeta;
  graph: GraphData;
  status: ProjectStatus;
} | null> {
  const storage = storageDirFor(projectDir);
  const [metaRaw, graphRaw, embRaw, enrRaw] = await Promise.all([
    readJsonSafe(join(storage, "meta.json")),
    readJsonSafe(join(storage, "graph.json")),
    readJsonSafe(join(storage, "embeddings.json")),
    readJsonSafe(join(storage, "enrichment.json")),
  ]);
  if (!isMeta(metaRaw) || !graphRaw) return null;

  let graph: GraphData;
  try {
    graph = parseGraphData(graphRaw);
  } catch {
    return null;
  }

  if (isSavedEmbeddings(embRaw) && embRaw.graphId === metaRaw.graphId) {
    graph = {
      ...graph,
      embeddings: { model: embRaw.model, dims: embRaw.dims, vectors: embRaw.vectors },
    };
  }

  if (isSavedEnrichment(enrRaw) && enrRaw.graphId === metaRaw.graphId) {
    graph = {
      ...graph,
      enrichment: enrRaw.enrichment,
      nodes: graph.nodes.map((node) => {
        const entry = enrRaw.entries[node.id];
        if (!entry) return node;
        return {
          ...node,
          ai_analysis: entry.ai_analysis,
          ...(entry.metadata_ai_analysis !== undefined
            ? { metadata: { ...node.metadata, ai_analysis: entry.metadata_ai_analysis } }
            : {}),
        };
      }),
    };
  }

  const status = await inspectProjectStatus(projectDir);
  return { projectDir, meta: metaRaw, graph, status };
}
