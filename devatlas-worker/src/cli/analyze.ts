import { realpath } from "node:fs/promises";
import { basename } from "node:path";
import { parseGraphData } from "../../../shared/graph-validation";
import { collectRepository, normalizeLocalPath, RepositoryError } from "../repository";
import { buildStaticGraph } from "../static-graph";
import { enrichGraph } from "../enrichment";
import { generateGraphEmbeddings, type BatchEmbedder } from "../embeddings";
import {
  canonicalProjectDir,
  computeSourceId,
  loadSavedProject,
  saveEmbeddings,
  saveEnrichmentSnapshot,
  saveStaticGraph,
} from "./storage";

interface AnalyzeOptions {
  target: string;
  home: string;
  enrich: boolean;
  signal: AbortSignal;
  onEnrichmentProgress?: (done: number, total: number, analyzed: number) => void;
  embedder?: BatchEmbedder;
}

export async function analyzeRepository({ target, home, enrich, signal, onEnrichmentProgress, embedder }: AnalyzeOptions) {
  const resolvedHome = await realpath(home).catch(() => home);
  const projectDir = await canonicalProjectDir(target);
  const directory = await normalizeLocalPath(projectDir, resolvedHome);
  if (!directory) throw new RepositoryError("Enter a readable local project directory.");

  const source = await collectRepository(directory, signal, resolvedHome);
  const report = await buildStaticGraph(directory, source, directory, basename(directory), signal, () => {});
  const staticGraph = parseGraphData({
    ...report,
    compatibility: source.compatibility,
  });

  // Save static graph immediately once built.
  const meta = await saveStaticGraph(directory, staticGraph, report.summary, computeSourceId(source.files), basename(directory));

  // Build and save embeddings in the same run; keep static graph if embeddings fail or are disabled.
  let embeddingsStatus: "saved" | "failed" = "failed";
  let embeddings = undefined;
  try {
    embeddings = await generateGraphEmbeddings(staticGraph, {
      signal,
      ...(embedder ? { embedder } : {}),
    });
    if (embeddings) {
      await saveEmbeddings(directory, meta.graphId, embeddings);
      embeddingsStatus = "saved";
    }
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    embeddingsStatus = "failed";
  }

  let enrichment: { total: number; analyzed: number; failed: number; reason?: string } | undefined;
  let finalGraph = parseGraphData({
    ...staticGraph,
    ...(embeddings ? { embeddings } : {}),
  });

  if (enrich) {
    const savedBeforeEnrich = await loadSavedProject(directory);
    const baseGraph = savedBeforeEnrich?.graph ?? finalGraph;
    let checkpointQueue = Promise.resolve();
    const queueCheckpoint = (summaryState?: { total: number; analyzed: number; failed: number; reason?: string }) => {
      checkpointQueue = checkpointQueue.then(async () => {
        const analyzedCount = baseGraph.nodes.filter((n) => typeof n.ai_analysis === "string" && n.ai_analysis.trim()).length;
        await saveEnrichmentSnapshot(
          directory,
          meta.graphId,
          baseGraph,
          summaryState ?? { total: baseGraph.nodes.length, analyzed: analyzedCount, failed: 0 },
        );
      }).catch(() => {});
    };

    try {
      enrichment = await enrichGraph(baseGraph, {
        files: source.files,
        signal,
        skipEnriched: true,
        ...(onEnrichmentProgress ? { onProgress: onEnrichmentProgress } : {}),
        onCheckpoint: () => queueCheckpoint(),
      });
      queueCheckpoint(enrichment);
      await checkpointQueue;
      finalGraph = parseGraphData({
        ...baseGraph,
        enrichment,
        ...(embeddings ? { embeddings } : {}),
      });
    } catch (error) {
      await checkpointQueue;
      if (error instanceof Error && error.name === "AbortError") throw error;
      enrichment = {
        total: baseGraph.nodes.length,
        analyzed: baseGraph.nodes.filter((n) => typeof n.ai_analysis === "string" && n.ai_analysis.trim()).length,
        failed: baseGraph.nodes.length,
        reason: error instanceof Error ? error.message : String(error),
      };
      await saveEnrichmentSnapshot(directory, meta.graphId, baseGraph, enrichment).catch(() => {});
    }
  }

  return {
    projectDir: directory,
    meta,
    graph: finalGraph,
    summary: report.summary,
    embeddingsStatus,
    enrichment,
  };
}

export async function enrichSavedProject({
  target,
  home,
  signal,
  onProgress,
}: {
  target: string;
  home: string;
  signal: AbortSignal;
  onProgress?: (done: number, total: number, analyzed: number) => void;
}) {
  const resolvedHome = await realpath(home).catch(() => home);
  const projectDir = await canonicalProjectDir(target);
  const saved = await loadSavedProject(projectDir);
  if (!saved) {
    throw new RepositoryError(`No saved graph found in ${projectDir}/.devatlas. Run \`devatlas analyze\` first.`);
  }

  const directory = await normalizeLocalPath(projectDir, resolvedHome);
  if (!directory) throw new RepositoryError("Enter a readable local project directory.");
  const source = await collectRepository(directory, signal, resolvedHome);
  if (saved.meta.sourceId !== computeSourceId(source.files)) {
    throw new RepositoryError("The saved graph does not match the current sources. Run `devatlas analyze` before enriching.");
  }

  let checkpointQueue = Promise.resolve();
  const queueCheckpoint = (summaryState?: { total: number; analyzed: number; failed: number; reason?: string }) => {
    checkpointQueue = checkpointQueue.then(async () => {
      const analyzedCount = saved.graph.nodes.filter((n) => typeof n.ai_analysis === "string" && n.ai_analysis.trim()).length;
      await saveEnrichmentSnapshot(
        directory,
        saved.meta.graphId,
        saved.graph,
        summaryState ?? {
          total: saved.graph.nodes.length,
          analyzed: analyzedCount,
          failed: Math.max(0, saved.graph.nodes.length - analyzedCount),
          reason: "Interrupted before completion",
        },
      );
    }).catch(() => {});
  };

  try {
    const enrichment = await enrichGraph(saved.graph, {
      files: source.files,
      signal,
      skipEnriched: true,
      ...(onProgress ? { onProgress } : {}),
      onCheckpoint: () => queueCheckpoint(),
    });
    queueCheckpoint(enrichment);
    await checkpointQueue;
    return { projectDir: directory, meta: saved.meta, enrichment };
  } catch (error) {
    queueCheckpoint();
    await checkpointQueue;
    throw error;
  }
}
