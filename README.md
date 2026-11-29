# DevAtlas

## Get started

[Install the CLI](#install-the-cli-from-github) to analyze local projects, [run the full website](#run-the-website-locally) to index GitHub repositories with a web account, or [launch the bundled demo](#run-the-hackathon-demo).

### Prerequisites

- Install Git and Node.js 22 or newer with npm on macOS, Linux, or Windows. Check your setup with `git --version`, `node --version`, and `npm --version`.
- The full website also needs PostgreSQL. The steps below use Docker with Compose v2. Start Docker before running them.
- The CLI, including its local Explorer, can run without PostgreSQL or GitHub sign-in. AI enrichment and model-backed chat use an optional Sarvam API key.

### Clone and install dependencies

Run these commands in a terminal. On Windows, use PowerShell or Command Prompt. If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm`.

```sh
git clone https://github.com/monojitgoswami69/DevNexus.git
cd DevNexus
npm ci
npm ci --prefix devatlas-worker
```

Keep the checkout after installation. The CLI uses the shared code and Explorer from this directory.

## Install the CLI from GitHub

### Check the build and register the command

From the repository root, run the worker build check and confirm the launcher runs.

```sh
npm --prefix devatlas-worker run build
node devatlas-worker/bin/devatlas.mjs --version
```

The build checks TypeScript. The executable is the checked-in Node.js launcher at `devatlas-worker/bin/devatlas.mjs`. npm links it as `devatlas` on macOS and Linux and creates a `devatlas.cmd` launcher on Windows.

```sh
cd devatlas-worker
npm link
cd ..
```

Run `devatlas --version` in a new terminal. If the command is missing, follow the PATH steps for your platform. See [npm link](https://docs.npmjs.com/cli/npm-link/) and [npm executable locations](https://docs.npmjs.com/cli/configuring-npm/folders/).

#### macOS and Linux

In zsh or Bash, add npm's global executable directory to the current shell and check the link.

```sh
export PATH="$(npm prefix -g)/bin:$PATH"
command -v devatlas
devatlas --version
```

For future terminals, add the `export` line to `~/.zshrc` for zsh or `~/.bashrc` for Bash. If you use a Bash login shell, make sure its login profile loads `~/.bashrc`. In fish, run `fish_add_path (npm prefix -g)/bin` to save the path. If `npm link` reports a permissions error, use a user-owned Node installation and run it again.

#### Windows

In PowerShell, add npm's global prefix directly to the current session and check the launcher.

```powershell
$npmPrefix = (npm.cmd prefix -g).Trim()
$env:Path = "$npmPrefix;$env:Path"
where.exe devatlas.cmd
devatlas.cmd --version
```

To save it for future PowerShell and Command Prompt windows, open **Edit environment variables for your account**, edit the user **Path**, add the directory printed by `npm.cmd prefix -g`, then reopen the terminal. Use `devatlas.cmd` if PowerShell blocks the `.ps1` launcher.

If you move the checkout or switch to a Node installation with a different npm prefix, run `npm link` again from `devatlas-worker/`. To remove the registration, run `npm unlink --global devatlas-worker`.

### Analyze a local project

Open a terminal in the project you want to analyze and run the following commands. Use `/exit` to leave terminal chat before starting the Explorer.

```sh
devatlas doctor .
devatlas analyze .
devatlas status .
devatlas chat .
devatlas serve .
```

You can also run the launcher directly, without adding it to PATH. From the DevAtlas checkout, run `node devatlas-worker/bin/devatlas.mjs help`. Pass a quoted project path to the same launcher when working on another directory.

## Run the website locally

The full website runs the Next.js app on port 3000, the DevAtlas worker on port 3001, and PostgreSQL on port 5432. Complete [Clone and install dependencies](#clone-and-install-dependencies) first.

### Start PostgreSQL

From the repository root, start the database and wait for it to be ready.

```sh
docker compose -p devatlas-demo up -d --wait db
```

### Configure the web app and worker

Create `.env.local` in the repository root using the settings below. Run `node -p "require('node:crypto').randomBytes(32).toString('hex')"` three times to generate separate values for `AUTH_SECRET`, `BACKEND_API_TOKEN`, and `DEVGRAPH_INTERNAL_SECRET`. The startup commands below load this file for both services.

```dotenv
DATABASE_DRIVER=postgres
DATABASE_URL=postgres://devgraph:devgraph@127.0.0.1:5432/devgraph
AUTH_URL=http://localhost:3000
AUTH_SECRET=replace_with_a_random_value

BACKEND_API_URL=http://127.0.0.1:3001
BACKEND_API_TOKEN=replace_with_a_different_random_value
DEVGRAPH_INTERNAL_SECRET=replace_with_a_third_random_value
DEVGRAPH_FRONTEND_URL=http://localhost:3000
HOST=127.0.0.1
PORT=3001
```

Email and password sign-in works with these settings. For GitHub sign-in and private repository indexing, create a GitHub OAuth app with homepage `http://localhost:3000` and callback `http://localhost:3000/api/auth/callback/github`. Add its `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` to `.env.local`. For AI enrichment and model-backed chat, add `SARVAM_API_KEY` to the same file.

### Create the schema and launch both services

For a fresh local database, run this from the repository root.

```sh
npm run db:push
```

In **terminal 1**, start the worker from the repository root and keep it running.

```sh
cd devatlas-worker
node --env-file=../.env.local --import tsx src/server.ts
```

In **terminal 2**, start Next.js from the repository root.

```sh
npm run dev -- --webpack --hostname 127.0.0.1 --port 3000
```

Open [the DevAtlas console](http://localhost:3000/console). Create an email account with a password of at least 12 characters, or sign in with GitHub if configured. Next to **Your Indexes**, click **+** and **Create New**, paste a public GitHub repository URL, and click **Start Indexing**. Open **Explorer** once the graph is available. The [worker health endpoint](http://127.0.0.1:3001/api/health) confirms that the worker is running.

For a production-mode web build on your machine, keep the worker and database running and replace the Next.js dev command with these commands in the repository root.

```sh
npm run build -- --webpack
npm start -- --hostname 127.0.0.1 --port 3000
```

To stop the local stack, press **Ctrl+C** in both service terminals and run `docker compose -p devatlas-demo down` from the repository root. The database volume persists across restarts.

For an existing hosted database, apply [the index run-tracking migration](drizzle/0004_index_analysis_run.sql) before upgrading the frontend and worker together.

## Run the hackathon demo

From the checkout with dependencies installed, launch the bundled Developer Portal fixture.

```sh
node devatlas-worker/bin/devatlas.mjs serve --demo
```

The worker indexes the fixture and opens the graph in an isolated local Explorer. The demo works without GitHub sign-in, PostgreSQL, or a Sarvam key. Add `--no-open` to print the Explorer URL.

1. Ask **What depends on validateToken?** Follow the call chain through the user service and route handlers to see which endpoints a change reaches.
2. Ask **What does getUser depend on?** Inspect the matched node's database relationship and source location.

## CLI storage and AI setup

`devatlas analyze` saves the static graph and 384-dim embeddings into `.devatlas/` inside the project directory (`graph.json`, `meta.json`, `embeddings.json`, and optional `enrichment.json`). Downstream embeddings and enrichment track the graph ID so stale artifacts from an earlier graph are automatically invalidated on reanalysis.

`devatlas config init` creates `~/.devatlas/config.json`. Set `sarvamApiKey` there or provide `SARVAM_API_KEY` in the shell to use Sarvam for `devatlas enrich`, `analyze --enrich`, and model-backed `devatlas chat`. Local static analysis, embeddings, status checks, and graph chat work without a key. Set `SARVAM_ENRICHMENT_MAX_REQUESTS` to cap paid enrichment attempts per run, including retries; `devatlas status` reports partial coverage and the stop reason, and `devatlas enrich` resumes from completed nodes. Set `DEVATLAS_HOME` to an absolute directory to override the user config directory.

`devatlas serve [path]` opens an already analyzed project's saved graph (including any saved AI summaries and embeddings) directly in the browser Explorer at [http://127.0.0.1:4321](http://127.0.0.1:4321). Use `--port N` for another port, `--no-open` to skip opening the browser, `--start` to run a production build, or `--demo` to launch the bundled demo workspace. Press **Ctrl+C** to stop both services.

### Configuration by service

Configure the root Next.js app from [.env.example](.env.example) and the worker from [devatlas-worker/.env.example](devatlas-worker/.env.example).

| Service | Setting | Purpose |
|---|---|---|
| Web | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `AUTH_SECRET`, `DATABASE_URL`, `DATABASE_DRIVER` | GitHub sign-in, Auth.js session signing, and PostgreSQL/Neon access. [Provider/session](auth.ts) · [Database client](lib/db.ts) |
| Web | `BACKEND_API_URL`, `BACKEND_API_TOKEN` | Worker origin and shared bearer token. [Proxy request](app/api/analyze/route.ts) |
| Web | `SARVAM_API_KEY`, `SARVAM_MODEL` | Optional model-backed explorer chat. Anonymous demo chat uses local graph queries. [Request policy](lib/chatRequest.ts) · [Sarvam client](lib/sarvam.ts) |
| Worker | `HOST`, `PORT`, `BACKEND_API_TOKEN`, `DEVATLAS_STATE_DIR` | Worker listener, service auth (required in production), and durable job state directory. [Listener](devatlas-worker/src/server.ts) · [HTTP router](devatlas-worker/src/http.ts) |
| Worker | `SARVAM_API_KEY`, `SARVAM_MODEL`, `SARVAM_ENRICHMENT_MAX_REQUESTS` | Optional dependency-ordered Sarvam node enrichment and attempt cap. [Enrichment](devatlas-worker/src/enrichment.ts) |
| Worker | `DEVGRAPH_LOCAL_ANALYSIS` | Enables local-directory indexing in non-production when set to `1`. [Server](devatlas-worker/src/server.ts) · [Path check](devatlas-worker/src/repository.ts) |
| Both | `DEVGRAPH_INTERNAL_SECRET`; `DEVGRAPH_FRONTEND_URL` on worker | Signed status and graph callbacks (`graph_built`, `completed`, `failed`, `cancelled`). [Sender](devatlas-worker/src/http.ts) · [Receiver](app/api/indexes/%5Bid%5D/pipeline/route.ts) |
| Local CLI | `DEVATLAS_HOME`, `DEVGRAPH_LOCAL_DATA_DIR`, `DEVGRAPH_DISABLE_DOTENV` | Override CLI config/data root, local web JSON store directory, or dotenv loading. [CLI config](devatlas-worker/src/cli/config.ts) · [Mode](lib/mode.ts) |

## How a graph reaches the explorer

The worker requires at least 50% of recognized programming-source files to use Python, JavaScript, or TypeScript. HTML, CSS, documents, and assets are excluded from that denominator. The worker reads up to 5,000 supported source files and 1,000 context files, subject to a 128 MB aggregate read budget and a 2 MB per-file limit. Graph snapshots support up to 60,000 nodes and 400,000 edges. The repository outline reports source skips, parser recovery, and unresolved route handlers. Static resolution follows provable lexical and import bindings. Reflection, runtime registration, and dynamically selected receivers can produce unresolved relationships. Enrichment coverage reports how many nodes received a validated answer. A partial result remains inspectable. Worker jobs persist under `devatlas-worker/.devatlas-state/` by default.

1. **Start.** Next.js verifies the session and index ownership, generates a `run_id`, and forwards the request to `POST /api/analyze` on `devatlas-worker`. The worker validates the GitHub URL or readable local directory, persists a `queued` job, and returns `202` with `job_id` and `run_id`. [Web boundary](app/api/analyze/route.ts) · [Worker router](devatlas-worker/src/http.ts)
2. **Build.** The worker runs `clone/collect → stage1_ast → stage2_classify → stage3_verify` using Tree-sitter (`javascript`, `typescript`, `tsx`, `python` grammars from `@vscode/tree-sitter-wasm`) and local `git log` history. The graph schema supports 17 node types and 17 relationship labels validated by [shared/graph-validation.ts](shared/graph-validation.ts). Once verified, the worker transitions the job to `graph_built`, persists the snapshot, and delivers the signed callback so the static graph is immediately viewable. [Static graph builder](devatlas-worker/src/static-graph.ts) · [Worker](devatlas-worker/src/worker.ts)
3. **Enrich.** `enrichGraph` traverses nodes in dependency order and queries Sarvam (`deepseekv4.1-flash-1017` by default) when `SARVAM_API_KEY` is set, verifying every source citation against the supplied excerpt before transitioning to `completed`. Without a key, the static graph still completes and reports enrichment coverage. [Enrichment](devatlas-worker/src/enrichment.ts)
4. **Persist and explore.** Signed callbacks (`/api/indexes/[id]/pipeline`) or authorized polling (`/api/analyze?job_id=...`) update the index. The explorer reads compacted graphs from `/api/indexes/[id]/graph`.

## Deployment

- **Web app (root):** Next.js (`npm run build` / `npm run start`), backed by PostgreSQL (`DATABASE_DRIVER=postgres` or `neon`) and pointing `BACKEND_API_URL` at the deployed worker with matching `BACKEND_API_TOKEN` and `DEVGRAPH_INTERNAL_SECRET`.
- **Worker (`devatlas-worker/`):** Persistent Node.js >= 22 service (`npm ci` then `npm start`), with `NODE_ENV=production`, `BACKEND_API_TOKEN`, `DEVGRAPH_FRONTEND_URL`, `DEVGRAPH_INTERNAL_SECRET`, and optional `SARVAM_API_KEY`. Health check: `GET /api/health`.

## Verify a checkout

In the **repository root**:

```sh
npm run lint
npx tsc --noEmit
npm test
npm run build
```

In **`devatlas-worker/`**:

```sh
npm run build
npm test
npm run test:local -- fixtures/express-app
```

The root suite includes `npm run verify-gold`: nine fixture pipelines (`stage1`, `stage2`, `stage3`, `staticResult`, and `worker` snapshots), the complete demo graph, worker contract (`api-worker.json`), and Next.js API contracts (`api-local.json`, `api-signed-out.json`) are compared byte-for-byte against `devatlas-worker/fixtures/__gold__/`. The [verifier](scripts/verify-gold.mts) only emits a single-fixture amendment candidate outside the fixture tree for review.
