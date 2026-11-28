import type { ClassifierContext } from "./context";
import { assetId, decisionId, docId } from "./identity";
import type { FrameworkTag } from "@/lib/pipeline/types";

export function classifyKnowledge(ctx: ClassifierContext) {
  const { stage1, input, truncations, repoFramework, working, byId, add, link, commitsFor, serviceNodeId, moduleByPath } = ctx;
  // ── Decisions from documentation conventions (ADR / RFC) ───────────────────
  const decisionDocPaths = new Set<string>();
  for (const path of Object.keys(input.allFiles)) {
    if (!/\.(md|mdx)$/i.test(path)) continue;
    if (/(^|\/)(adr|decisions|rfc)(\/|$)/i.test(path) || /^adr[-_\s]?\d+/i.test(path.split("/").pop() ?? "")) {
      decisionDocPaths.add(path);
    }
  }
  for (const path of decisionDocPaths) {
    const content = input.allFiles[path];
    if (content === undefined) continue;
    const lineCount = content.split("\n").length;
    const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? path.split("/").pop()!;
    const id = decisionId(path, 1);
    if (!byId.has(id)) {
      add({
        node: {
          id,
          name: heading.slice(0, 120),
          type: "Decision",
          file_path: path,
          line_range: { start: 1, end: lineCount },
          ai_analysis: "",
          commit_history: commitsFor(path),
          direct_dependents: [],
          direct_dependencies: [],
          source: "adr",
          title: heading.slice(0, 200),
        },
        sourceFile: path,
        framework: repoFramework.framework as FrameworkTag,
        sourceExcerpt: "",
      });
      link(serviceNodeId, id, "CONTAINS");
      link(id, serviceNodeId, "GOVERNS");
    }
  }

  // ── Documents (docs layer) ─────────────────────────────────────────────────
  const DOC_EXTENSIONS = /\.(md|mdx|rst|txt)$/i;
  let documentsCreated = 0;
  for (const path of Object.keys(input.allFiles)) {
    if (documentsCreated >= ctx.limits.maxDocuments) {
      truncations.push({
        what: "documents",
        limit: ctx.limits.maxDocuments,
        actual: documentsCreated + 1,
        detail: `Only the first ${ctx.limits.maxDocuments} documentation files became Document nodes.`,
      });
      break;
    }
    if (!DOC_EXTENSIONS.test(path) || decisionDocPaths.has(path)) continue;
    const content = input.allFiles[path];
    if (content === undefined) continue;
    const lineCount = content.split("\n").length;
    const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? path.split("/").pop()!;
    const id = docId(path);
    if (byId.has(id)) continue;
    add({
      node: {
        id,
        name: heading.slice(0, 120),
        type: "Document",
        file_path: path,
        line_range: { start: 1, end: lineCount },
        ai_analysis: "",
        commit_history: commitsFor(path),
        direct_dependents: [],
        direct_dependencies: [],
        docKind: /\.mdx$/i.test(path) ? "mdx" : /\.md$/i.test(path) ? "markdown" : /\.rst$/i.test(path) ? "rst" : "text",
        title: heading.slice(0, 200),
      },
      sourceFile: path,
      framework: repoFramework.framework as FrameworkTag,
      sourceExcerpt: "",
    });
    link(serviceNodeId, id, "CONTAINS");
    documentsCreated++;
  }
  // The root README documents the service itself.
  const readmePath = Object.keys(input.allFiles).find((p) => /^readme\.md$/i.test(p.split("/").pop() ?? ""));
  if (readmePath && moduleByPath.size >= 0) {
    const readmeId = docId(readmePath);
    if (byId.has(readmeId)) link(readmeId, serviceNodeId, "DOCUMENTS");
  }

  // ── Assets (non-source files from the repository tree) ─────────────────────
  const ASSET_EXTENSIONS = /\.(png|jpe?g|gif|svg|ico|webp|pdf|zip|tar|gz|tgz|mp4|mp3|wav|mov|avi)$/i;
  function assetKind(path: string): string {
    if (/\.(mp4|mov|avi|webp)$/i.test(path)) return "video";
    if (/\.(mp3|wav)$/i.test(path)) return "audio";
    if (/\.pdf$/i.test(path)) return "pdf";
    if (/\.(zip|tar|gz|tgz)$/i.test(path)) return "archive";
    return "image";
  }
  let assetsCreated = 0;
  for (const path of input.tree) {
    if (assetsCreated >= ctx.limits.maxAssets) {
      truncations.push({
        what: "assets",
        limit: ctx.limits.maxAssets,
        actual: assetsCreated + 1,
        detail: `Only the first ${ctx.limits.maxAssets} assets became Asset nodes.`,
      });
      break;
    }
    if (!ASSET_EXTENSIONS.test(path)) continue;
    const id = assetId(path);
    if (byId.has(id)) continue;
    add({
      node: {
        id,
        name: path.split("/").pop() ?? path,
        type: "Asset",
        file_path: path,
        line_range: null,
        ai_analysis: "",
        commit_history: commitsFor(path),
        direct_dependents: [],
        direct_dependencies: [],
        assetKind: assetKind(path),
      },
      sourceFile: path,
      framework: repoFramework.framework as FrameworkTag,
      sourceExcerpt: "",
    });
    link(serviceNodeId, id, "CONTAINS");
    assetsCreated++;
  }

  // Decision anchors come from actual syntax-tree comments.
  let anchorsCreated = 0;
  let anchorsSeen = 0;
  for (const parsed of stage1.parsed) {
    const comments = parsed.decisionComments ?? [];
    anchorsSeen += comments.length;
    for (const comment of comments.slice(0, ctx.limits.maxDecisionAnchorsPerFile)) {
      if (anchorsCreated >= ctx.limits.maxDecisions) break;
      const id = decisionId(parsed.file.path, comment.line);
      if (byId.has(id)) continue;
      add({
        node: {
          id,
          name: comment.text.slice(0, 100),
          type: "Decision",
          file_path: parsed.file.path,
          line_range: { start: comment.line, end: comment.line },
          ai_analysis: "",
          commit_history: commitsFor(parsed.file.path),
          direct_dependents: [],
          direct_dependencies: [],
          source: "comment",
          title: `${comment.kind}: ${comment.text}`,
        },
        sourceFile: parsed.file.path,
        framework: parsed.framework,
        sourceExcerpt: "",
      });
      link(serviceNodeId, id, "CONTAINS");
      let governed: string | undefined;
      let shortestRange = Infinity;
      for (const candidate of working) {
        if (candidate.sourceFile !== parsed.file.path || (candidate.node.type !== "Function" && candidate.node.type !== "Class")) continue;
        const range = candidate.node.line_range;
        if (!range || comment.line < range.start || comment.line > range.end) continue;
        const length = range.end - range.start;
        if (length < shortestRange || (length === shortestRange && candidate.node.type === "Function")) {
          shortestRange = length;
          governed = candidate.node.id;
        }
      }
      governed ??= moduleByPath.get(parsed.file.path);
      if (governed && governed !== id) link(id, governed, "GOVERNS");
      anchorsCreated++;
    }
  }
  if (anchorsCreated < anchorsSeen) {
    truncations.push({
      what: "decisions", limit: ctx.limits.maxDecisions, actual: anchorsSeen,
      detail: `${anchorsCreated} of ${anchorsSeen} comment decisions fit the per-file and repository limits.`,
    });
  }
}
