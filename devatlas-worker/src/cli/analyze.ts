import { realpath } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { parseGraphData } from "../../../shared/graph-validation";
import { collectRepository, cloneGithub, normalizeGithubUrl, normalizeLocalPath, RepositoryError } from "../repository";
import { buildStaticGraph } from "../static-graph";
import { enrichGraph } from "../enrichment";
import { generateGraphEmbeddings, type BatchEmbedder } from "../embeddings";

interface Options {
  target: string;
  home: string;
  enrich: boolean;
  signal: AbortSignal;
  onEnrichmentProgress?: (done: number, total: number, analyzed: number) => void;
  embedder?: BatchEmbedder;
}

export async function analyzeRepository({ target, home, enrich, signal, onEnrichmentProgress, embedder }: Options) {
  const github = normalizeGithubUrl(target);
  if (!github && (/^https?:/i.test(target) || /^git@/i.test(target))) {
    throw new RepositoryError("Enter a GitHub repository URL or a readable local directory.");
  }
  const temp = github ? await mkdtemp(join(tmpdir(), "devatlas-cli-")) : null;
  try {
    const resolvedHome = await realpath(home).catch(() => home);
    const expanded = target === "~" ? homedir() : target.startsWith("~/") ? join(homedir(), target.slice(2)) : resolve(target);
    const directory = temp ?? await normalizeLocalPath(expanded, resolvedHome);
    if (!directory) throw new RepositoryError("Enter a readable local project directory.");
    if (github) await cloneGithub(github, directory, process.env.GITHUB_TOKEN, signal);
    const source = await collectRepository(directory, signal, resolvedHome);
    const report = await buildStaticGraph(directory, source, github ?? directory, basename(github ?? directory), signal, () => {});
    const enrichment = enrich ? await enrichGraph(report, {
      files: source.files, signal, ...(onEnrichmentProgress ? { onProgress: onEnrichmentProgress } : {}),
    }) : undefined;
    const embeddings = await generateGraphEmbeddings(report, {
      signal,
      ...(embedder ? { embedder } : {}),
    });
    const graph = parseGraphData({
      ...report,
      compatibility: source.compatibility,
      ...(enrichment ? { enrichment } : {}),
      ...(embeddings ? { embeddings } : {}),
    });
    return { graph, summary: report.summary };
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true });
  }
}
