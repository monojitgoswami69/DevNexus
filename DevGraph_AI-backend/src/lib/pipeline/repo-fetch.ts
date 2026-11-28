/**
 * Repository source fetching via shallow git clone.
 *
 * Uses `git clone --depth 1` for the latest state only — no history inflation.
 * Smart exclusion skips developer mistakes like pushed node_modules, venv, etc.
 *
 * Commit history is fetched separately in Phase 2 via the GitHub API.
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { rm, readdir, readFile, stat } from "fs/promises";
import { realpathSync, statSync } from "fs";
import { homedir } from "os";
import { basename, join, relative } from "path";
import type { CommitDetail } from "@/lib/types";
import type { TruncationNotice } from "@/lib/pipeline/types";
import { changedFiles, commitPage, historyIssue, HistoryError, type HistoryIssue } from './history-wire';
import { PipelineError } from './errors';

const execFileAsync = promisify(execFile);

export interface RepoRef {
  owner: string;
  repo: string;
}

export function parseGithubUrl(url: string): RepoRef | null {
  const cleaned = url.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const path = cleaned
    .replace(/^git@github\.com:/i, "")
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "");
  if (path === cleaned && !/^github\.com\//i.test(cleaned) && !/^www\.github\.com\//i.test(cleaned)) return null;
  const match = path.match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)\/([A-Za-z0-9][A-Za-z0-9_.-]*)$/);
  if (!match?.[1] || !match[2]) return null;
  return { owner: match[1], repo: match[2] };
}

export interface FetchResult {
  files: Record<string, string>;
  tree: string[];
  commits: CommitDetail[];
  fileCommits: Map<string, CommitDetail[]>;
  defaultBranch: string;
  truncations: TruncationNotice[];
}

// ─── Smart exclusion ─────────────────────────────────────────────────────────

/**
 * Directories that should NEVER be in version control. If a developer pushed
 * these by mistake, we skip them entirely — no point parsing them.
 */
const ALWAYS_EXCLUDED = new Set([
  "node_modules", ".git", ".next", "dist", "build", "out", ".output",
  ".turbo", ".parcel-cache", "vendor", "__pycache__", ".venv", "venv",
  "env", ".env", ".test-tmp", "coverage", ".yarn", ".pnp", "site-packages",
  ".idea", ".vscode", ".vercel", ".terraform", "Pods", "bower_components",
  "target", "bin", "obj", ".gradle", ".angular",
]);

/**
 * File patterns that are not source code — lock files, binaries, assets.
 * These are skipped during parsing to focus on actual code.
 */
const EXCLUDED_FILE_PATTERNS = [
  /\.lock$/, /package-lock\.json$/, /yarn\.lock$/, /pnpm-lock\.yaml$/,
  /\.png$/, /\.jpg$/, /\.jpeg$/, /\.gif$/, /\.svg$/, /\.ico$/, /\.webp$/,
  /\.pdf$/, /\.zip$/, /\.tar$/, /\.gz$/, /\.woff$/, /\.woff2$/, /\.ttf$/,
  /\.eot$/, /\.mp4$/, /\.mp3$/, /\.wav$/, /\.db$/, /\.sqlite$/,
];

/** Maximum files to parse — prevents runaway analysis on huge repos. */
const MAX_SOURCE_FILES = 500;
/** Maximum file size to read (400 KB). */
const MAX_FILE_BYTES = 400_000;
/** Maximum total bytes across all files. */
const MAX_TOTAL_BYTES = 20_000_000;

function isExcludedDir(name: string): boolean {
  return ALWAYS_EXCLUDED.has(name);
}

function isExcludedFile(filename: string): boolean {
  return EXCLUDED_FILE_PATTERNS.some((re) => re.test(filename));
}

function isSourceFile(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return [
    "ts", "tsx", "js", "jsx", "mjs", "cjs",
    "py", "pyi",
    "json",  // package.json, tsconfig, etc.
    "toml",  // pyproject.toml
    "txt",   // requirements.txt
    "md", "mdx", "rst",   // documentation — Document/Decision nodes
    "yml", "yaml",        // infra manifests — compose / k8s
    "tf",                 // Terraform — Infra nodes
  ].includes(ext);
}

// ─── Shallow clone ─────────────────────────────────────────────────────────────

/**
 * Clones the repo with `--depth 1` — only the latest commit, no history.
 * This is fast and avoids downloading the full history.
 *
 * The LFS smudge/clean filters are disabled explicitly: repositories configured
 * with git-lfs (microsoft/vscode, for example) fail to clone outright on hosts
 * without the `git-lfs` binary ("git-lfs: command not found"). Checking out
 * pointer files instead of binaries is exactly what we want anyway — binaries
 * are never parsed.
 */
async function shallowClone(repoUrl: string, targetDir: string): Promise<string> {
  await execFileAsync("git", [
    "-c", "filter.lfs.process=",
    "-c", "filter.lfs.required=false",
    "-c", "filter.lfs.smudge=",
    "-c", "filter.lfs.clean=",
    "clone", "--depth", "1", "--no-tags", repoUrl, targetDir,
  ], {
    timeout: 120_000,
    maxBuffer: 10 * 1024 * 1024,
  });
  return targetDir;
}

/**
 * Reads the default branch name from the cloned repo.
 */
async function getDefaultBranch(cloneDir: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", cloneDir, "rev-parse", "--abbrev-ref", "HEAD"]);
    return stdout.trim();
  } catch {
    console.warn('GIT_BRANCH_UNAVAILABLE: unable to determine checked-out branch');
    return "unknown";
  }
}

/**
 * Walks the filesystem with smart exclusion, reading source files.
 */
async function collectFiles(
  dir: string,
  root: string,
  files: Record<string, string>,
  tree: string[],
): Promise<{ truncations: TruncationNotice[]; totalBytes: number }> {
  const truncations: TruncationNotice[] = [];
  let totalBytes = 0;
  let budgetExhausted = false;
  let unreadable = 0;
  let firstUnreadable = '';
  function skippedRead(path: string): void {
    if (!unreadable) firstUnreadable = relative(root, path);
    unreadable++;
  }

  async function walk(currentDir: string): Promise<void> {
    if (budgetExhausted) return;

    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch (cause) {
      if (currentDir === root) throw new PipelineError('SOURCE_UNREADABLE', 'Unable to read the repository root.', cause);
      skippedRead(currentDir);
      return;
    }

    for (const entry of entries) {
      if (budgetExhausted) break;

      const full = join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (isExcludedDir(entry.name)) continue;
        // Smart guard: if a directory has > 1000 entries, it's likely a mistake
        try {
          const subEntries = await readdir(full);
          if (subEntries.length > 1000) {
            truncations.push({
              what: "large directory",
              limit: 1000,
              actual: subEntries.length,
              detail: `Directory '${relative(root, full)}' has ${subEntries.length} entries — skipped (likely a developer mistake).`,
            });
            continue;
          }
        } catch { skippedRead(full); continue; }
        await walk(full);
      } else if (entry.isFile()) {
        const relPath = relative(root, full).split("\\").join("/");
        tree.push(relPath);

        if (!isSourceFile(entry.name) || isExcludedFile(entry.name)) continue;

        try {
          const st = await stat(full);
          if (st.size > MAX_FILE_BYTES) {
            truncations.push({
              what: "oversized file",
              limit: MAX_FILE_BYTES,
              actual: st.size,
              detail: `'${relPath}' is ${Math.round(st.size / 1024)}KB — skipped.`,
            });
            continue;
          }

          totalBytes += st.size;
          if (totalBytes > MAX_TOTAL_BYTES) {
            budgetExhausted = true;
            truncations.push({
              what: "total bytes",
              limit: MAX_TOTAL_BYTES,
              actual: totalBytes,
              detail: "Byte budget exhausted; remaining files not read.",
            });
            break;
          }

          files[relPath] = await readFile(full, "utf8");
        } catch {
          // Individual file read failure is non-fatal.
          skippedRead(full);
        }
      }
    }
  }

  await walk(dir);
  if (unreadable) truncations.push({ what: 'unreadable sources', limit: 0, actual: unreadable,
    detail: `SOURCE_UNREADABLE: skipped ${unreadable} file(s) or directories; first: ${firstUnreadable}` });

  // Enforce the cap on source files — previously this only reported the
  // truncation while still reading every file, so the advertised 500-file
  // bound did not actually exist (the byte budget was the only real limit).
  const sourceFilePaths = Object.keys(files);
  if (sourceFilePaths.length > MAX_SOURCE_FILES) {
    for (const path of sourceFilePaths.slice(MAX_SOURCE_FILES)) delete files[path];
    truncations.push({
      what: "source files",
      limit: MAX_SOURCE_FILES,
      actual: sourceFilePaths.length,
      detail: `Repository has ${sourceFilePaths.length} source files; only the first ${MAX_SOURCE_FILES} were parsed.`,
    });
  }

  return { truncations, totalBytes };
}

// ─── Recent commits (for Phase 1 initial data) ─────────────────────────────────

function expectedGitAbsence(error: unknown): boolean {
  return error instanceof Error && 'stderr' in error && typeof error.stderr === 'string' &&
    /not a git repository|does not have any commits|no such remote/i.test(error.stderr);
}

async function fetchRecentCommits(cloneDir: string): Promise<CommitDetail[]> {
  try {
    const { stdout } = await execFileAsync("git", [
      "-C", cloneDir, "log", "--max-count=20", "--format=%H%x1f%an%x1f%aI%x1f%s",
    ]);
    return stdout.trim().split("\n").filter(Boolean).map((line) => {
      const [sha, author, timestamp, message] = line.split("\x1f");
      return {
        sha: (sha ?? "").slice(0, 10),
        author: author ?? "unknown",
        timestamp: timestamp ?? "",
        message: message ?? "",
        ai_commit_analysis: "",
      } as CommitDetail;
    });
  } catch (error) {
    if (!expectedGitAbsence(error)) console.warn('GIT_LOG_UNAVAILABLE: recent commits could not be read');
    return [];
  }
}

// ─── Native local-directory analysis ──────────────────────────────────────────

export function isLocalAnalysisEnabled(): boolean {
  if (process.env.DEVGRAPH_LOCAL_ANALYSIS === "1") return true;
  if (process.env.DEVGRAPH_LOCAL_ANALYSIS === "0") return false;
  // Default: enabled outside production. In production it must be opted into
  // explicitly — an API that reads arbitrary filesystem paths is a local-file
  // read surface and has no business being on by default on a deployed host.
  return process.env.NODE_ENV !== "production";
}

/**
 * Validates and normalises a caller-supplied local directory path.
 * Expands `~`, resolves symlinks to their real target, and requires an
 * existing directory. Returns null for anything that is not a usable root.
 */
export function parseLocalPath(input: string): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  let expanded = trimmed;
  if (expanded === "~") expanded = homedir();
  else if (expanded.startsWith("~/")) expanded = join(homedir(), expanded.slice(2));
  if (!expanded.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(expanded)) return null; // absolute paths only
  try {
    const resolved = realpathSync(expanded);
    const statInfo = statSync(resolved);
    if (!statInfo.isDirectory()) return null;
    // Never analyse the filesystem root itself — nothing useful, walks forever.
    if (resolved === "/" || /^[A-Za-z]:[\\/]?$/.test(resolved)) return null;
    return resolved;
  } catch {
    return null;
  }
}

/**
 * Analyses a local directory in place — no cloning. Same smart exclusion,
 * file caps, and byte budget as the clone path. When the directory is a git
 * repository, recent commits come from the local `git log`, and a GitHub
 * origin (if configured) is derived so Phase 2 commit enrichment still works.
 */
export async function fetchLocalRepository(
  rootPath: string,
  onProgress?: (done: number, total: number) => void,
): Promise<FetchResult & { repoRef: RepoRef | null; repoName: string }> {
  let root = rootPath;
  try {
    root = realpathSync(rootPath);
  } catch (cause) { throw new PipelineError('SOURCE_UNREADABLE', 'Local analysis directory is no longer accessible.', cause); }

  const repoName = basename(root);
  const truncations: TruncationNotice[] = [];

  onProgress?.(0, 3);

  const files: Record<string, string> = {};
  const tree: string[] = [];
  const { truncations: fileTruncations } = await collectFiles(root, root, files, tree);
  truncations.push(...fileTruncations);
  onProgress?.(1, 3);

  // Local git history when the directory is a repository.
  const commits = await fetchRecentCommits(root);

  // Derive a GitHub ref from the origin so Phase 2 enrichment still functions.
  let repoRef: RepoRef | null = null;
  try {
    const { stdout } = await execFileAsync("git", ["-C", root, "remote", "get-url", "origin"]);
    repoRef = parseGithubUrl(stdout.trim());
  } catch (error) {
    if (!expectedGitAbsence(error)) console.warn('GIT_ORIGIN_UNAVAILABLE: commit enrichment cannot determine the origin');
  }

  onProgress?.(2, 3);

  return {
    files,
    tree,
    commits,
    fileCommits: new Map(),
    defaultBranch: "local",
    truncations,
    repoRef,
    repoName,
  };
}

// ─── Main fetch ─────────────────────────────────────────────────────────────────

export async function fetchRepository(
  ref: RepoRef,
  onProgress?: (done: number, total: number) => void,
): Promise<FetchResult> {
  const repoUrl = `https://github.com/${ref.owner}/${ref.repo}.git`;
  const cloneDir = `/tmp/devgraph-${ref.owner}-${ref.repo}-${Date.now()}`;

  try {
    onProgress?.(0, 1);
    await shallowClone(repoUrl, cloneDir);
    onProgress?.(1, 2);

    const defaultBranch = await getDefaultBranch(cloneDir);
    onProgress?.(2, 3);

    const files: Record<string, string> = {};
    const tree: string[] = [];

    const { truncations } = await collectFiles(cloneDir, cloneDir, files, tree);
    onProgress?.(3, 4);

    const commits = await fetchRecentCommits(cloneDir);

    return {
      files,
      tree,
      commits,
      fileCommits: new Map(),
      defaultBranch,
      truncations,
    };
  } finally {
    // Clean up the clone directory
    try { await rm(cloneDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

// ─── Phase 2: Full commit history via GitHub API ──────────────────────────────

/**
 * Fetches a bounded, paginated commit history via the GitHub API.
 * For each commit, fetches the changed files and builds a per-file commit map.
 *
 * Runs after the static graph is built, stopping at the history/request caps,
 * the end of the available history, or a provider failure.
 */
export async function fetchFullCommitHistory(
  ref: RepoRef,
  onProgress?: (processed: number, total: number | null) => void,
): Promise<{ commits: CommitDetail[]; fileCommits: Map<string, CommitDetail[]>; incomplete?: HistoryIssue }> {
  const headers: Record<string, string> = {
    "User-Agent": "DevGraph-AI",
    Accept: "application/vnd.github+json",
  };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const fileCommits = new Map<string, CommitDetail[]>();
  const allCommits: CommitDetail[] = [];
  let page = 1;
  const perPage = 50;
  const maxCommits = 50;
  const maxDetailRequests = 20;
  let detailRequests = 0;
  let incomplete: HistoryIssue | undefined;

  while (true) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${ref.owner}/${ref.repo}/commits?per_page=${perPage}&page=${page}`,
        { headers, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) {
        // Silent failure here looked identical to an empty repository — surface it.
        console.error(`Commit history fetch failed for ${ref.owner}/${ref.repo}: HTTP ${res.status}${res.status === 403 ? " (rate limit?)" : ""}`);
        incomplete = { code: 'HISTORY_HTTP_ERROR', detail: `GitHub returned HTTP ${res.status}` };
        break;
      }

      const raw = commitPage(await res.json());
      if (raw.length === 0) break;

      for (const c of raw) {
        if (allCommits.length >= maxCommits) break;
        const commit = c.commit;
        allCommits.push(commit);

        // The list endpoint is cheap, but a per-commit detail request is not.
        // Bound detail lookups so a public unauthenticated run cannot exhaust
        // GitHub's hourly rate limit on a large repository.
        if (detailRequests < maxDetailRequests) {
          detailRequests++;
          try {
            const detailRes = await fetch(
              `https://api.github.com/repos/${ref.owner}/${ref.repo}/commits/${c.sha}`,
              { headers, signal: AbortSignal.timeout(15_000) },
            );
            if (!detailRes.ok) throw new HistoryError('HISTORY_HTTP_ERROR', `GitHub returned HTTP ${detailRes.status}`);
            for (const filename of changedFiles(await detailRes.json())) {
              const list = fileCommits.get(filename) ?? [];
              list.push(commit);
              fileCommits.set(filename, list);
            }
          } catch (error) { incomplete ??= historyIssue(error); }
        }

        onProgress?.(allCommits.length, maxCommits);
      }

      if (allCommits.length >= maxCommits || raw.length < perPage) break;
      page++;

      // Safety valve: don't fetch more than 50 pages even if GitHub ignores
      // the bounded page size in a future API change.
      if (page > 50) break;
    } catch (error) {
      incomplete ??= historyIssue(error);
      break;
    }
  }

  return { commits: allCommits, fileCommits, ...(incomplete ? { incomplete } : {}) };
}
