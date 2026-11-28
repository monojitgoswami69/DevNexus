import type { ClassifierContext } from "./context";
import { authorId } from "./identity";
import type { FrameworkTag } from "@/lib/pipeline/types";

export function classifyAuthors(ctx: ClassifierContext) {
  const { input, truncations, repoFramework, byId, add, link, moduleByPath } = ctx;
  // ── Authors (ownership graph from commit history) ──────────────────────────
  const authorStats = new Map<string, Map<string, number>>(); // author → file → commit count
  const bumpAuthor = (author: string, file: string | null): void => {
    if (!author || author === "unknown") return;
    const perFile = authorStats.get(author) ?? new Map<string, number>();
    if (file) perFile.set(file, (perFile.get(file) ?? 0) + 1);
    else perFile.set("__repo__", (perFile.get("__repo__") ?? 0) + 1);
    authorStats.set(author, perFile);
  };
  if (input.fileCommits) {
    for (const [file, commits] of input.fileCommits) {
      for (const c of commits) bumpAuthor(c.author, file);
    }
  } else {
    for (const c of input.commitHistory) bumpAuthor(c.author, null);
  }
  const rankedAuthors = [...authorStats.entries()]
    .sort((a, b) => {
      const total = (m: Map<string, number>) => [...m.values()].reduce((x, y) => x + y, 0);
      return total(b[1]) - total(a[1]);
    })
    .slice(0, ctx.limits.maxAuthors);
  if (authorStats.size > ctx.limits.maxAuthors) {
    truncations.push({
      what: "authors",
      limit: ctx.limits.maxAuthors,
      actual: authorStats.size,
      detail: `Only the ${ctx.limits.maxAuthors} most active authors became Author nodes.`,
    });
  }
  for (const [author, perFile] of rankedAuthors) {
    const id = authorId(author);
    if (byId.has(id)) continue;
    const commitCount = [...perFile.values()].reduce((x, y) => x + y, 0);
    add({
      node: {
        id,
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
      },
      sourceFile: null,
      framework: repoFramework.framework as FrameworkTag,
      sourceExcerpt: "",
    });
    const ownedFiles = [...perFile.entries()]
      .filter(([file]) => file !== "__repo__")
      .sort((a, b) => b[1] - a[1])
      .slice(0, ctx.limits.maxAuthoredEdgesPerAuthor);
    for (const [file] of ownedFiles) {
      const moduleIdForFile = moduleByPath.get(file);
      if (moduleIdForFile) link(id, moduleIdForFile, "AUTHORED");
    }
  }
}
