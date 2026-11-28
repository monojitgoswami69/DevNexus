import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

interface ServeConfig {
  port: number;
  openBrowser: boolean;
  home: string;
}

const host = "127.0.0.1";
const workerRoot = fileURLToPath(new URL("../../", import.meta.url));
const root = resolve(workerRoot, "..");
const require = createRequire(import.meta.url);

function parseFlags(args: string[], config: ServeConfig) {
  let { port, openBrowser } = config;
  let enrich = false;
  let demo = false;
  let mode: "dev" | "start" | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--no-open") openBrowser = false;
    else if (arg === "--enrich") enrich = true;
    else if (arg === "--demo") demo = true;
    else if (arg === "--dev" || arg === "--start") {
      const nextMode = arg === "--dev" ? "dev" : "start";
      if (mode && nextMode !== mode) throw new Error("Choose either --dev or --start.");
      mode = nextMode;
    } else if (arg === "--port" || arg.startsWith("--port=")) {
      port = Number(arg === "--port" ? args[++i] : arg.slice("--port=".length));
    } else throw new Error(`Unknown serve option: ${arg}`);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("The web port must be an integer from 1 to 65535.");
  }
  return { port, openBrowser, enrich, demo, mode: mode ?? "dev" };
}

async function probePort(port: number) {
  const server = createServer();
  await new Promise<void>((done, reject) => {
    server.once("error", reject);
    server.listen(port, host, done);
  });
  const address = server.address();
  await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));
  if (!address || typeof address === "string") throw new Error("Unable to reserve a loopback port.");
  return address.port;
}

async function stageWebApp(directory: string) {
  // Next reads dotenv files relative to the project. This project contains only
  // web sources and dependencies, so it cannot inherit the checkout's dotenv.
  const files = [
    "app", "components", "lib", "public", "auth.ts", "next.config.mjs",
    "package.json", "package-lock.json", "postcss.config.js", "tailwind.config.js", "tsconfig.json",
    "DevGraph_AI-backend/src/lib/http-methods.ts",
    "DevGraph_AI-backend/src/lib/relationships.ts",
    "devatlas-worker/src/compact-graph.ts", "devatlas-worker/src/graph-limits.ts",
  ];
  await Promise.all([
    ...files.map(async file => {
      const target = join(directory, file);
      await mkdir(dirname(target), { recursive: true });
      await cp(join(root, file), target, { recursive: true });
    }),
    cp(join(workerRoot, "src/cli/web-proxy.ts"), join(directory, "proxy.ts")),
    symlink(join(root, "node_modules"), join(directory, "node_modules"), "junction"),
  ]);
}

function launchBrowser(url: string) {
  const command = process.platform === "darwin" ? ["open", url]
    : process.platform === "win32" ? ["explorer.exe", url] : ["xdg-open", url];
  const browser = spawn(command[0]!, command.slice(1), { stdio: "ignore", detached: true });
  browser.on("error", () => {});
  browser.unref();
}

function signalChild(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.pid === undefined) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

async function waitForJson(
  url: string,
  ready: (response: unknown) => boolean,
  signal: AbortSignal,
  timeout: number,
) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    let value: unknown;
    try {
      const result = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) });
      if (result.ok) value = await result.json();
    } catch {
      signal.throwIfAborted();
    }
    if (value !== undefined && ready(value)) return;
    await delay(250, undefined, { signal });
  }
  throw new Error(`Timed out waiting for ${url}.`);
}

function workerReady(value: unknown) {
  return typeof value === "object" && value !== null
    && "status" in value && value.status === "ok" && "service" in value && value.service === "devatlas-worker";
}

function webReady(value: unknown) {
  return typeof value === "object" && value !== null
    && "local" in value && value.local === true && "github" in value && value.github === false;
}

async function prepareDemo(origin: string, signal: AbortSignal) {
  const localPath = join(root, "DevGraph_AI-backend", "fixtures", "complex-app");
  async function post(path: string, payload: Record<string, string>) {
    const response = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    const result = await response.json();
    if (!response.ok) {
      const error = result && typeof result === "object" && "error" in result ? result.error : null;
      throw new Error(typeof error === "string" ? error : `Demo request failed (${response.status}).`);
    }
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("The console returned an invalid demo response.");
    }
    return result as Record<string, unknown>;
  }
  const index = await post("/api/indexes", { repoName: "Developer Portal Demo", repoUrl: localPath });
  if (typeof index.id !== "string") throw new Error("The console did not return a demo index ID.");
  const id = encodeURIComponent(index.id);
  const job = await post("/api/analyze", { index_id: index.id, local_path: localPath });
  if (typeof job.job_id !== "string") throw new Error("The worker did not return a demo job ID.");
  const query = new URLSearchParams({ job_id: job.job_id, index_id: index.id, view: "status" });
  await waitForJson(`${origin}/api/analyze?${query}`, (value) => {
    if (typeof value !== "object" || value === null) return false;
    if ("graph_available" in value && value.graph_available === true) return true;
    if ("status" in value && (value.status === "failed" || value.status === "cancelled")) {
      throw new Error("error" in value && typeof value.error === "string" ? value.error : `Demo indexing ${value.status}.`);
    }
    return false;
  }, signal, 45_000);
  return `${origin}/explorer?index=${id}`;
}

export async function runServe(args: string[], env: NodeJS.ProcessEnv, config: ServeConfig): Promise<void> {
  const flags = parseFlags(args, config);
  if (flags.enrich && !env.SARVAM_API_KEY?.trim()) {
    throw new Error("Set SARVAM_API_KEY or sarvamApiKey in devatlas config before using --enrich.");
  }
  const next = createRequire(join(root, "package.json")).resolve("next/dist/bin/next");
  const tsx = require.resolve("tsx");
  await probePort(flags.port);
  let workerPort = await probePort(0);
  while (workerPort === flags.port) workerPort = await probePort(0);
  const uiUrl = `http://${host}:${flags.port}`;
  const workerUrl = `http://${host}:${workerPort}`;
  const directory = await mkdtemp(join(tmpdir(), "devatlas-web-"));
  const data = flags.demo ? join(directory, "demo-data") : resolve(config.home);
  const localEnv = { ...env };
  for (const key of Object.keys(localEnv)) {
    if (/^(?:AUTH_|NEXTAUTH_|GITHUB_|DATABASE_|POSTGRES_|PG[A-Z]|NEON_|NEXT_PRIVATE_)/i.test(key)) {
      delete localEnv[key];
    }
  }
  Object.assign(localEnv, {
    AUTH_SECRET: randomBytes(32).toString("hex"),
    AUTH_URL: uiUrl,
    BACKEND_API_TOKEN: randomBytes(32).toString("hex"),
    BACKEND_API_URL: workerUrl,
    DEVATLAS_LOCAL_ORIGIN: uiUrl,
    DEVATLAS_STATE_DIR: join(data, "worker"),
    DEVGRAPH_DISABLE_DOTENV: "1",
    DEVGRAPH_FRONTEND_URL: uiUrl,
    DEVGRAPH_INTERNAL_SECRET: randomBytes(32).toString("hex"),
    DEVGRAPH_LOCAL: "1",
    DEVGRAPH_LOCAL_ANALYSIS: "1",
    DEVGRAPH_LOCAL_DATA_DIR: join(data, "web"),
    NEXT_TELEMETRY_DISABLED: "1",
  });
  const abort = new AbortController();
  const onSignal = () => abort.abort();
  const children = new Map<ChildProcess, Promise<void>>();
  let failure: Error | undefined;

  function start(label: string, command: string[], cwd: string, childEnv: NodeJS.ProcessEnv, oneShot = false) {
    const child = spawn(process.execPath, command, {
      cwd,
      env: childEnv,
      detached: process.platform !== "win32",
      stdio: ["ignore", "inherit", "inherit"],
    });
    const fail = (error: Error) => {
      if (abort.signal.aborted) return;
      failure = error;
      abort.abort(error);
    };
    const closed = new Promise<void>(done => {
      child.once("error", error => fail(new Error(`Unable to start ${label}: ${error.message}`)));
      child.once("close", (code, signal) => {
        if (!oneShot || code !== 0) fail(new Error(`${label} exited (${signal ?? code}).`));
        if (oneShot && code === 0) children.delete(child);
        done();
      });
    });
    children.set(child, closed);
    return closed;
  }

  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  try {
    await stageWebApp(directory);
    abort.signal.throwIfAborted();

    const webEnv = { ...localEnv, NODE_ENV: flags.mode === "dev" ? "development" : "production" };
    if (flags.mode === "start") {
      await start("Next.js build", [next, "build", "--webpack"], directory, webEnv, true);
      abort.signal.throwIfAborted();
    }

    start("DevAtlas worker", ["--import", tsx, "src/server.ts"], workerRoot, {
      ...localEnv, TSX_TSCONFIG_PATH: join(workerRoot, "tsconfig.json"),
      HOST: host, NODE_ENV: "development", PORT: String(workerPort),
      ...(!flags.enrich ? { SARVAM_API_KEY: "" } : {}),
    });
    await waitForJson(`${workerUrl}/api/health`, workerReady, abort.signal, 30_000);

    start("Next.js web server", [
      next, flags.mode, ...(flags.mode === "dev" ? ["--webpack"] : []), "--hostname", host, "--port", String(flags.port),
    ], directory, webEnv);
    await waitForJson(`${uiUrl}/api/mode`, webReady, abort.signal, 90_000);

    const entryUrl = flags.demo ? await prepareDemo(uiUrl, abort.signal) : `${uiUrl}/console`;
    console.log(`DevAtlas web UI: ${entryUrl}`);
    console.log(`Local data: ${data}`);
    if (flags.demo) console.log('Try asking “What depends on validateToken?”');
    if (flags.openBrowser) launchBrowser(entryUrl);
    abort.signal.throwIfAborted();
    await new Promise<void>(done => abort.signal.addEventListener("abort", () => done(), { once: true }));
    abort.signal.throwIfAborted();
  } catch (error) {
    if (failure) throw failure;
    if (!abort.signal.aborted) throw error;
  } finally {
    abort.abort();
    const closing = Promise.all(children.values());
    for (const child of children.keys()) signalChild(child, "SIGTERM");
    const escalation = setTimeout(() => {
      for (const child of children.keys()) signalChild(child, "SIGKILL");
    }, 2_000);
    try {
      await closing;
    } finally {
      clearTimeout(escalation);
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      await rm(directory, { recursive: true, force: true });
    }
  }
}
