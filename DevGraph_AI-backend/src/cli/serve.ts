/**
 * `devgraph serve` — a fully isolated local DevGraph instance.
 *
 * Topology mirrors the cloud deployment on one machine:
 *   - backend daemon (child process, in-process pipeline, native local dirs)
 *   - Next.js UI on its own port, proxying to the backend
 *   - file-based storage under ~/.devgraph/ (no Neon, no cloud account)
 *   - synthetic local session — no sign-in or GitHub OAuth
 *   - signed backend→frontend callbacks so status persists headlessly
 *
 * Machine-level config: ~/.devgraph/config.json
 */

import { createServer } from "http";
import { randomUUID } from "crypto";
import { resolve } from "path";
import { existsSync, readdirSync, statSync } from "fs";
import { spawn, spawnSync } from "child_process";
import nextFactory from "next";
import { loadConfig, configDir } from "./config";
import { fileURLToPath } from "url";

interface ServeFlags { port: number | undefined; backendPort: number | undefined; open: boolean; dev: boolean; rebuild: boolean }

function parseFlags(argv: string[]): ServeFlags {
  const num = (prefix: string) => {
    const flag = argv.find((a) => a.startsWith(prefix));
    return flag ? parseInt(flag.slice(prefix.length), 10) : undefined;
  };
  return {
    port: num("--port="),
    backendPort: num("--backend-port="),
    open: !argv.includes("--no-open"),
    dev: argv.includes("--dev"),
    rebuild: argv.includes("--rebuild"),
  };
}

function repoRoot(): string {
  const here = fileURLToPath(import.meta.url); // .../src/cli/serve.ts
  return resolve(here, "../../../..");
}

/** Newest source mtime under app/ lib/ + root auth/next config — for staleness checks. */
function newestSourceMtime(root: string): number {
  let newest = 0;
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = resolve(dir, entry.name);
      const mtime = statSync(full).mtimeMs;
      if (entry.isDirectory()) visit(full);
      else if (mtime > newest) newest = mtime;
    }
  };
  for (const d of ["app", "lib", "components"]) {
    const full = resolve(root, d);
    if (existsSync(full)) visit(full);
  }
  for (const f of ["auth.ts", "next.config.mjs", "tailwind.config.js"]) {
    const full = resolve(root, f);
    if (existsSync(full)) newest = Math.max(newest, statSync(full).mtimeMs);
  }
  return newest;
}

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open"
    : process.platform === "win32" ? "start"
    : "xdg-open";
  try {
    spawn(cmd, [url], { stdio: "ignore", detached: true }).unref();
  } catch { /* browser open is best-effort */ }
}

export async function runServe(argv: string[]): Promise<void> {
  const flags = parseFlags(argv);
  const config = loadConfig();
  const root = repoRoot();
  const uiPort = flags.port ?? config.port;
  const backendPort = flags.backendPort ?? (uiPort + 1);

  // ── Local-instance environment ──
  process.env.DEVGRAPH_LOCAL = "1";
  process.env.DEVGRAPH_LOCAL_ANALYSIS = "1";
  // The UI verifies callbacks from the child, which inherits this same value.
  process.env.DEVGRAPH_INTERNAL_SECRET = `local-${randomUUID()}`;
  if (!process.env.AUTH_SECRET) process.env.AUTH_SECRET = `local-${randomUUID()}${randomUUID()}`;

  console.error(`Local data dir: ${configDir()}`);

  // ── Backend daemon (child process) ──
  const backend = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    cwd: resolve(root, "DevGraph_AI-backend"),
    env: {
      ...process.env,
      PORT: String(backendPort),
      DEVGRAPH_LOCAL: "1",
      DEVGRAPH_LOCAL_ANALYSIS: "1",
      DEVGRAPH_FRONTEND_URL: `http://127.0.0.1:${uiPort}`,
      NODE_ENV: process.env.NODE_ENV ?? "development",
    },
    stdio: "inherit",
  });
  let stopping = false;
  const stopBackend = () => { stopping = true; backend.kill(); };
  process.once('exit', stopBackend);
  backend.on("exit", (code) => {
    if (stopping) return;
    console.error(`Backend exited (${code}) — shutting down.`);
    process.exit(code || 1);
  });

  // Wait for the backend to answer its health probe.
  const backendUrl = `http://127.0.0.1:${backendPort}`;
  // The UI's analysis proxy targets the child backend.
  process.env.BACKEND_API_URL = backendUrl;
  let ready = false;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${backendUrl}/api/health`, { signal: AbortSignal.timeout(1_000) });
      const health: unknown = res.ok ? await res.json() : null;
      if (health !== null && typeof health === 'object' && 'status' in health && health.status === 'healthy' &&
          'service' in health && health.service === 'DevGraph AI Backend') { ready = true; break; }
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }

  if (!ready) {
    stopBackend();
    throw new Error('BACKEND_NOT_READY: local analyzer did not pass its health check');
  }

  // ── UI build (stale-aware) ──
  const buildIdPath = resolve(root, ".next/BUILD_ID");
  const stale = flags.rebuild || !existsSync(buildIdPath)
    || statSync(buildIdPath).mtimeMs < newestSourceMtime(root);
  if (!flags.dev && stale) {
    console.error("Building the UI (next build) — first run or sources changed…");
    const build = spawnSync("npx", ["next", "build"], {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, DEVGRAPH_LOCAL: "1" },
    });
    if (build.status !== 0) {
      console.error("UI build failed — run `npm run build` manually for details.");
      stopBackend();
      process.exitCode = 1;
      return;
    }
  }

  // ── Next UI (this process) ──
  const nextApp = nextFactory({ dev: flags.dev, dir: root });
  await nextApp.prepare().catch(error => { stopBackend(); throw error; });
  const nextHandler = nextApp.getRequestHandler();

  const uiUrl = `http://127.0.0.1:${uiPort}`;
  const server = createServer((req, res) => { void nextHandler(req, res); });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(uiPort, '127.0.0.1', () => { server.off('error', reject); resolveListen(); });
  }).catch(async error => { stopBackend(); await nextApp.close(); throw error; });

  console.log("");
  console.log("  DevGraph — local instance");
  console.log("  ─────────────────────────");
  console.log(`  UI:            ${uiUrl}`);
  console.log(`  Analyzer API:  ${backendUrl}`);
  console.log(`  Sign-in:       none (isolated local session)`);
  console.log(`  Storage:       ${configDir()}`);
  console.log(`  Stop:          Ctrl+C`);
  console.log("");

  if (flags.open && config.openBrowser) openBrowser(uiUrl);

  const shutdown = (): void => {
    server.close(() => process.exit(0));
    stopBackend();
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
