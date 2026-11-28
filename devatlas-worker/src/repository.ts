import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { open, opendir, realpath, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, parse, relative, sep } from "node:path";
import { promisify, TextDecoder } from "node:util";
import { languageForPath } from "../../DevGraph_AI-backend/src/lib/pipeline/ast-engine";
import type { CommitDetail } from "../../DevGraph_AI-backend/src/lib/types";

const exec = promisify(execFile);
const maxFileBytes = 2_000_000;
export const maxSourceFiles = 5_000;
const maxContextFiles = 1_000;
const maxTotalBytes = 128_000_000;
const maxTreeEntries = 100_000;
const utf8 = new TextDecoder("utf-8", { fatal: true });
export const compatibilityThreshold = 0.5;

const ignoredDirectories = new Set([
  ".git", ".github", "node_modules", "bower_components", "vendor", ".venv", "venv", "site-packages",
  "__pycache__", ".next", ".nuxt", ".output", "dist", "build", "out", "coverage", "target", "obj",
  ".turbo", ".cache", ".yarn", ".idea", ".vscode",
]);
const unsupportedSource = new Set([
  ".c", ".h", ".cc", ".cpp", ".cxx", ".hh", ".hpp", ".cs", ".go", ".java", ".kt", ".kts",
  ".scala", ".swift", ".rs", ".dart", ".rb", ".rake", ".php", ".phtml", ".ex", ".exs", ".erl",
  ".hrl", ".clj", ".cljs", ".cljc", ".lua", ".pl", ".pm", ".r", ".jl", ".zig", ".nim", ".d",
  ".fs", ".fsx", ".hs", ".lhs", ".ml", ".mli", ".elm", ".groovy", ".gradle", ".sol", ".vb",
  ".m", ".mm", ".pas", ".f", ".f90", ".asm", ".s", ".cr", ".v", ".sv", ".vhd", ".ada",
]);
const contextExtensions = new Set([".md", ".mdx", ".rst", ".yaml", ".yml", ".tf"]);
const contextNames = new Set(["package.json", "tsconfig.json", "jsconfig.json", "requirements.txt", "pyproject.toml", "pipfile"]);

export class RepositoryError extends Error {}

export function normalizeGithubUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 512) return undefined;
  const match = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)([a-z\d][a-z\d-]{0,38})\/([a-z\d_][a-z\d_.-]{0,199})\/?$/i.exec(value.trim());
  if (!match?.[1] || !match[2]) return undefined;
  return `https://github.com/${match[1]}/${match[2].replace(/\.git$/i, "")}`;
}

export async function normalizeLocalPath(value: unknown, stateDir: string): Promise<string | undefined> {
  if (typeof value !== "string" || value.length > 4_096 || !isAbsolute(value)) return undefined;
  try {
    const path = await realpath(value);
    if (path === parse(path).root) return undefined;
    const fromState = relative(stateDir, path);
    if (!fromState.startsWith(`..${sep}`) && fromState !== "..") return undefined;
    return (await stat(path)).isDirectory() ? path : undefined;
  } catch {
    return undefined;
  }
}

function gitEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    SYSTEMROOT: process.env.SYSTEMROOT,
    LANG: "C.UTF-8",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
  };
  return env;
}

export async function cloneGithub(url: string, directory: string, token: string | undefined, signal: AbortSignal) {
  const env = gitEnvironment();
  const devNull = process.platform === "win32" ? "NUL" : "/dev/null";
  const config: Record<string, string> = {
    "credential.helper": "",
    "core.hooksPath": devNull,
    "protocol.allow": "never",
    "protocol.https.allow": "always",
    "http.followRedirects": "false",
    "filter.lfs.process": "",
    "filter.lfs.smudge": "",
    "filter.lfs.required": "false",
  };
  if (token) {
    config["http.https://github.com/.extraHeader"] = `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  }
  const entries = Object.entries(config);
  env.GIT_CONFIG_COUNT = String(entries.length);
  entries.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  try {
    await exec("git", ["clone", "--depth", "50", "--single-branch", "--no-tags", "--no-recurse-submodules",
      "--", `${url}.git`, directory], { env, signal, timeout: 120_000, maxBuffer: 2_000_000 });
  } catch {
    signal.throwIfAborted();
    throw new RepositoryError("Unable to clone the GitHub repository. Check the repository URL and GitHub access.");
  }
}

export interface Compatibility {
  supported_files: number;
  source_files: number;
  fraction: number;
  threshold: number;
}

function isSupported(path: string) {
  return typeof languageForPath(path) === "string";
}

function isGenerated(name: string) {
  return /(?:\.min\.(?:js|ts)|\.bundle\.js|\.generated\.[^.]+|\.g\.dart|\.designer\.cs|_pb2(?:_grpc)?\.py)$/i.test(name);
}

export async function collectRepository(directory: string, signal: AbortSignal, excludedDirectory?: string) {
  const tree: string[] = [];
  const files: Record<string, string> = Object.create(null);
  let visited = 0;
  let skipped = 0;
  let loadedSource = 0;
  let loadedContext = 0;
  let skippedSource = 0;
  let bytesRead = 0;
  let supportedFiles = 0;
  let sourceFiles = 0;

  async function walk(parent: string, depth: number): Promise<void> {
    signal.throwIfAborted();
    if (depth > 64) throw new RepositoryError("The repository directory structure exceeds the indexing limit.");
    const directoryHandle = await opendir(parent);
    for await (const entry of directoryHandle) {
      signal.throwIfAborted();
      if (++visited > maxTreeEntries) throw new RepositoryError("The repository has too many files to assess language support.");
      const fullPath = join(parent, entry.name);
      if (entry.isDirectory() && !ignoredDirectories.has(entry.name) && fullPath !== excludedDirectory) {
        await walk(fullPath, depth + 1);
      }
      if (!entry.isFile() || isGenerated(entry.name)) continue;
      const path = relative(directory, fullPath).split(sep).join("/");
      tree.push(path);

      const ext = extname(path).toLowerCase();
      const supported = isSupported(path);
      if (supported) supportedFiles++;
      if (supported || unsupportedSource.has(ext)) sourceFiles++;
    }
  }

  await walk(directory, 0);
  tree.sort();
  const fraction = sourceFiles ? supportedFiles / sourceFiles : 0;
  const compatibility: Compatibility = {
    supported_files: supportedFiles, source_files: sourceFiles, fraction, threshold: compatibilityThreshold,
  };

  if (supportedFiles && fraction >= compatibilityThreshold) {
    const sourcePaths = tree.filter(isSupported);
    // When a checkout exceeds the file budget, keep production source ahead
    // of tests, fixtures, and examples while preserving deterministic ordering.
    if (sourcePaths.length > maxSourceFiles) {
      const isSupporting = (path: string) => /(?:^|\/)(?:tests?|__tests__|fixtures|examples|benchmarks?)(?:\/|$)/i.test(path);
      sourcePaths.sort((a, b) => Number(isSupporting(a)) - Number(isSupporting(b)));
    }
    const contextPaths = tree.filter((path) => contextNames.has(basename(path).toLowerCase()) ||
      contextExtensions.has(extname(path).toLowerCase())).sort();
    for (const path of [...sourcePaths, ...contextPaths]) {
      signal.throwIfAborted();
      const supported = isSupported(path);
      const recordSkip = () => {
        skipped++;
        if (supported) skippedSource++;
      };
      const fileCapReached = supported ? loadedSource >= maxSourceFiles : loadedContext >= maxContextFiles;
      if (fileCapReached || bytesRead >= maxTotalBytes) {
        recordSkip();
        continue;
      }
      try {
        // Ignore symlinks, including a file swapped after the directory walk.
        const handle = await open(join(directory, path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const entry = await handle.stat();
          if (!entry.isFile() || entry.size > maxFileBytes || bytesRead + entry.size > maxTotalBytes) {
            recordSkip();
            continue;
          }
          const buffer = Buffer.alloc(entry.size);
          let length = 0;
          while (length < entry.size) {
            signal.throwIfAborted();
            const read = await handle.read(buffer, length, entry.size - length, length);
            if (!read.bytesRead) break;
            length += read.bytesRead;
          }
          if (length !== entry.size || buffer.includes(0)) {
            recordSkip();
            continue;
          }
          files[path] = utf8.decode(buffer);
          if (supported) loadedSource++;
          else loadedContext++;
          bytesRead += length;
        } finally {
          await handle.close();
        }
      } catch {
        signal.throwIfAborted();
        recordSkip();
      }
    }
  }

  signal.throwIfAborted();
  // Keep output ordering identical regardless of which candidates were selected first.
  const orderedFiles: Record<string, string> = Object.create(null);
  for (const path of tree) if (Object.hasOwn(files, path)) orderedFiles[path] = files[path]!;
  return { tree, files: orderedFiles, compatibility, skipped, loadedSource, skippedSource };
}

export async function repositoryHistory(directory: string, files: Record<string, string>, signal: AbortSignal) {
  const commits: CommitDetail[] = [];
  const fileCommits = new Map<string, CommitDetail[]>();
  try {
    // Require this directory's own metadata. A local fixture inside another
    // checkout should never inherit the enclosing repository's authors.
    await stat(join(directory, ".git"));
    const { stdout } = await exec("git", ["-C", directory, "log", "--no-decorate", "--max-count=50",
      "--format=%x00%H%x00%an%x00%aI%x00%s", "--name-only", "-z", "--"],
    { env: gitEnvironment(), signal, timeout: 15_000, maxBuffer: 4_000_000 });
    const fields = stdout.split("\0");
    for (let i = 0; i + 4 < fields.length;) {
      if (fields[i++] !== "") break;
      const [sha, author, timestamp, message] = fields.slice(i, i + 4);
      i += 4;
      if (!sha || !author || !timestamp || message === undefined) break;
      const commit = { sha, author: author.slice(0, 20_000), timestamp, message: message.slice(0, 20_000), ai_commit_analysis: "" };
      commits.push(commit);
      let firstPath = true;
      while (fields[i]) {
        const raw = fields[i++]!;
        const path = firstPath && raw.startsWith("\n") ? raw.slice(1) : raw;
        firstPath = false;
        if (!Object.hasOwn(files, path) || !isSupported(path)) continue;
        const touched = fileCommits.get(path) ?? [];
        touched.push(commit);
        fileCommits.set(path, touched);
      }
    }
  } catch {
    signal.throwIfAborted();
  }
  return { commits, fileCommits };
}
