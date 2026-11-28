import { LIMITS } from "./limits";
import type { Stage1Output } from "@/lib/pipeline/stage1-ast";
import type { Stage2Input } from "./types";
import type { FrameworkEvidence, FrameworkTag, RawClass, RawFunction, TruncationNotice, WorkingNode } from "@/lib/pipeline/types";
import { attributeFile, readManifests, summariseFrameworks } from "@/lib/pipeline/framework-attribution";
import { buildTestIndex, detectPort, detectServiceLanguage } from "./metadata";
import { aliasResolverFor, buildImportBindings, buildImportedSymbolBindings } from "./resolution";
import type { CommitDetail } from "@/lib/types";
import { slug } from "./identity";

export function prepareClassifier(stage1: Stage1Output, input: Stage2Input) {
  const truncations: TruncationNotice[] = [];
  const manifest = readManifests(input);

  // ── Framework attribution, per file, before any classification ──────────────
  const frameworkByFile: Record<string, FrameworkEvidence> = {};
  for (const parsed of stage1.parsed) {
    const evidence = attributeFile(parsed, manifest);
    parsed.framework = evidence.framework;
    frameworkByFile[parsed.file.path] = evidence;
  }
  const repoFramework = summariseFrameworks(frameworkByFile);

  const working: WorkingNode[] = [];
  const byId = new Map<string, WorkingNode>();

  const duplicateIds = new Set<string>();
  const add = (wn: WorkingNode): void => {
    if (byId.has(wn.node.id)) {
      duplicateIds.add(wn.node.id);
      return;
    }
    byId.set(wn.node.id, wn);
    working.push(wn);
  };

  // Edges are collected separately then applied, so both directions stay in sync.
  const edges: { from: string; to: string; relationship: string }[] = [];
  const link = (from: string, to: string, relationship: string): void => {
    if (from !== to) edges.push({ from, to, relationship });
  };

  const commits = input.commitHistory;
  const fileCommits = input.fileCommits;
  const testIndex = buildTestIndex(stage1);
  const allFilePaths = new Set(stage1.parsed.map((p) => p.file.path));
  const configContents = new Map<string, string>();
  for (const [path, content] of Object.entries(input.allFiles)) {
    const base = path.split("/").pop() ?? "";
    if (base === "tsconfig.json" || base === "jsconfig.json") {
      configContents.set(path, content);
    }
  }
  const aliasesFor = aliasResolverFor(configContents);
  const importBindings = buildImportBindings(stage1, aliasesFor);
  const importedSymbolBindings = buildImportedSymbolBindings(stage1, aliasesFor);

  /** Returns file-specific commits when available, otherwise the shared list. */
  const commitsFor = (filePath: string | null): CommitDetail[] => {
    if (!filePath || !fileCommits) return commits;
    return fileCommits.get(filePath) ?? [];
  };

  // ── Service node ────────────────────────────────────────────────────────────
  const serviceNodeId = `srv-${slug(input.repoName)}`;
  add({
    node: {
      id: serviceNodeId,
      name: input.repoName,
      type: "Service",
      file_path: null,
      line_range: null,
      ai_analysis: "",
      commit_history: commits,
      direct_dependents: [],
      direct_dependencies: [],
      language: detectServiceLanguage(stage1),
      // Port is only reported when it is actually discoverable in source.
      port: detectPort(stage1),
      git_repo: input.repoUrl,
    },
    sourceFile: null,
    framework: repoFramework.framework as FrameworkTag,
    sourceExcerpt: "",
  });

  // ── Functions and Classes ───────────────────────────────────────────────────
  /** name -> candidate IDs, used to resolve call and handler references. */
  const functionsByName = new Map<string, { id: string; filePath: string; className: string | null; jsScope?: NonNullable<RawFunction["jsScope"]> }[]>();
  const classesByName = new Map<string, { id: string; filePath: string }[]>();

  // Component spans replace their Function nodes — the same declaration is
  // modeled once, at the component level.
  const classIds = new Map<RawClass, string>();
  const callableIds = new Map<RawFunction, string>();

  const moduleByPath = new Map<string, string>();
  return { stage1, input, duplicateIds, limits: { ...LIMITS, ...input.limits }, truncations, repoFramework, frameworkByFile, working, byId, add, edges, link, commitsFor, serviceNodeId, functionsByName, classesByName, classIds, callableIds, moduleByPath, testIndex, allFilePaths, aliasesFor, importBindings, importedSymbolBindings };
}

export type ClassifierContext = ReturnType<typeof prepareClassifier>;
