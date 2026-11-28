import { boundGraphDisplay } from "./graph-display";
import { MAX_GRAPH_EDGES, MAX_GRAPH_NODES } from "./graph-limits";
import { runStage1 } from "../../DevGraph_AI-backend/src/lib/pipeline/stage1-ast";
import { runStage2 } from "../../DevGraph_AI-backend/src/lib/pipeline/stage2-classify";
import { assertSchemaConformance, runStage3 } from "../../DevGraph_AI-backend/src/lib/pipeline/stage3-verify";
import type { GraphEdge, PipelineResult } from "../../DevGraph_AI-backend/src/lib/pipeline/types";
import type { StrictGraphNode } from "../../DevGraph_AI-backend/src/lib/types";
import { collectRepository, maxSourceFiles, repositoryHistory, RepositoryError } from "./repository";

function edgesFor(nodes: StrictGraphNode[]): GraphEdge[] {
  const ids = new Set(nodes.map(({ id }) => id));
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    for (const relation of node.direct_dependencies) {
      if (!ids.has(relation.id)) continue;
      const key = JSON.stringify([node.id, relation.id, relation.relationship]);
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        id: `e${edges.length + 1}`,
        source: node.id,
        target: relation.id,
        label: relation.relationship,
        provenance: relation.relationship === "CALLS" ? "resolved" : "extracted",
      });
    }
  }
  return edges;
}

export async function buildStaticGraph(
  directory: string,
  source: Awaited<ReturnType<typeof collectRepository>>,
  repoUrl: string,
  repoName: string,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
) {
  if (!source.compatibility.supported_files || source.compatibility.fraction < source.compatibility.threshold) {
    const { supported_files, source_files, threshold } = source.compatibility;
    throw new RepositoryError(
      `This repository contains ${supported_files} supported files out of ${source_files} programming source files. Indexing requires at least one JavaScript, TypeScript, or Python file and at least ${threshold * 100}% supported source files.`,
    );
  }

  const { files, tree, skipped, loadedSource, skippedSource } = source;
  const parsed = await runStage1(files, (done, total) => {
    signal.throwIfAborted();
    onProgress(0.2 + 0.25 * (done / total));
  });
  if (!parsed.parsed.length) throw new RepositoryError("No readable JavaScript, TypeScript, or Python source files could be parsed.");
  const { commits, fileCommits } = await repositoryHistory(directory, files, signal);
  signal.throwIfAborted();
  const classified = runStage2(parsed, {
    repoUrl, repoName,
    limits: { maxModules: maxSourceFiles, maxNodes: MAX_GRAPH_NODES, maxSubsystemMembers: MAX_GRAPH_NODES, maxPackages: 2_000 },
    packageJson: files["package.json"] ?? null,
    requirementsTxt: files["requirements.txt"] ?? null,
    pyprojectToml: files["pyproject.toml"] ?? null,
    allFiles: files, tree, commitHistory: commits, fileCommits,
  });
  let shortened = 0;
  for (const { node } of classified.nodes) {
    if (boundGraphDisplay(node)) shortened++;
  }
  const verified = runStage3(classified.nodes, files, new Set(tree));
  const nodes = verified.nodes.map(({ node }) => node);
  if (assertSchemaConformance(nodes).length) throw new RepositoryError("The generated graph failed structural verification.");
  const edges = edgesFor(nodes);
  if (edges.length > MAX_GRAPH_EDGES) throw new RepositoryError(`The graph has ${edges.length} edges and exceeds the ${MAX_GRAPH_EDGES}-edge snapshot limit.`);
  const types = new Map<string, number>();
  for (const node of nodes) types.set(node.type, (types.get(node.type) ?? 0) + 1);
  const summary: PipelineResult["summary"] = {
    total_components: nodes.length,
    functions: types.get("Function") ?? 0,
    endpoints: types.get("APIEndpoint") ?? 0,
    classes: types.get("Class") ?? 0,
    dependencies: types.get("ExternalPackage") ?? 0,
    services: types.get("Service") ?? 0,
    db_tables: types.get("DBTable") ?? 0,
    modules: types.get("Module") ?? 0,
  };
  const truncations = [...classified.truncations];
  if (shortened) truncations.push({ what: "graph display fields", limit: 0, actual: shortened,
    detail: `${shortened} nodes contain shortened display fields. Source locations still identify the complete declarations.` });
  if (skipped) truncations.push({ what: "unread source and context files", limit: 0, actual: skipped,
    detail: `${loadedSource} source files were read and ${skippedSource} were skipped. ${skipped - skippedSource} context files were skipped. Limits, binary contents or read errors can cause skips.` });
  const quarantined = verified.report.quarantinedIds.length;
  if (quarantined) truncations.push({ what: "unverified graph nodes", limit: 0, actual: quarantined,
    detail: `Verification excluded ${quarantined} nodes with invalid source locations or unresolved relationships.` });
  const unmatchedRoutes = verified.report.issues.filter(issue => issue.code === "ORPHANED_ENDPOINT" && issue.severity === "warning").length;
  if (unmatchedRoutes) truncations.push({ what: "unresolved route handlers", limit: 0, actual: unmatchedRoutes,
    detail: `${unmatchedRoutes} statically declared routes have unresolved handlers. Their route nodes are available without HANDLES edges.` });
  const parseIssues = parsed.failures.length + parsed.parsed.filter(file => file.parseErrors.length).length;
  if (parseIssues) truncations.push({ what: "parse issues", limit: 0, actual: parseIssues,
    detail: `${parseIssues} supported source files had parse issues. The static graph may omit relationships.` });
  return {
    nodes, edges, summary, commitsProcessed: commits.length, reports: { verification: verified.report },
    framework_by_file: classified.frameworkByFile, detected_framework: classified.repoFramework, truncations,
  };
}

export type StaticGraph = Awaited<ReturnType<typeof buildStaticGraph>>;
