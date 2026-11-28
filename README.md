# DevAtlas

## Run the hackathon demo

From the checkout with dependencies installed, run:

```sh
node devatlas-worker/bin/devatlas.mjs serve --demo
```

The worker indexes the bundled Developer Portal fixture (`devatlas-worker/fixtures/complex-app`) and opens the resulting graph in a temporary local workspace. The demo works without GitHub sign-in, a database, or a Sarvam key. With `SARVAM_API_KEY` configured, chat uses DeepSeek V4.1 Flash 1017. Add `--no-open` to print the explorer URL, or `--enrich` to analyze the demo nodes in the background.

1. Ask **What depends on validateToken?** The explorer highlights the function. Follow the upstream call chain through the user service and route handlers to see which endpoints a change reaches.
2. Ask **What does getUser depend on?** Open the matched node and inspect its database relationship and source location.
3. Or analyze and query from the terminal using the simplified CLI workflow:

```sh
node devatlas-worker/bin/devatlas.mjs analyze devatlas-worker/fixtures/complex-app
node devatlas-worker/bin/devatlas.mjs status devatlas-worker/fixtures/complex-app
node devatlas-worker/bin/devatlas.mjs chat devatlas-worker/fixtures/complex-app
```

## Run the web GUI

DevAtlas runs as two Node.js application processes sharing wire types and validation primitives in `shared/`:

- **Next.js web app** (repository root): owns authentication, index authorization, PostgreSQL/local persistence, explorer UI, and graph chat.
- **Stateful worker** (`devatlas-worker/`): owns repository cloning and intake, language detection, Tree-sitter AST parsing, relationship classification, graph verification, and Sarvam node enrichment.

1. Install dependencies with `npm ci` in the root and `npm ci` in `devatlas-worker/`.
2. Start the local database with `docker compose -p devatlas-demo up -d --wait db`. In a root `.env.local` set `DATABASE_DRIVER=postgres`, `DATABASE_URL=postgres://devgraph:devgraph@127.0.0.1:5432/devgraph`, `AUTH_URL=http://localhost:3000` and a random `AUTH_SECRET`. Hosted deployments can use Neon with `DATABASE_DRIVER=neon`.
3. Set `BACKEND_API_URL=http://127.0.0.1:3001`, `DEVGRAPH_FRONTEND_URL=http://localhost:3000` and separate random values for `BACKEND_API_TOKEN` and `DEVGRAPH_INTERNAL_SECRET`. Configure `SARVAM_API_KEY` and optionally `SARVAM_MODEL`. GitHub OAuth also requires `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
4. For a fresh local database, run `node --env-file=.env.local node_modules/drizzle-kit/bin.cjs push` from the root. From `devatlas-worker/`, run `node --env-file-if-exists=../.env --env-file=../.env.local --import tsx src/server.ts`. This gives `.env.local` precedence over `.env`, as in Next.js. From the root, run `npm run dev -- --hostname 127.0.0.1 --port 3000`.
5. Open [the console](http://localhost:3000/console), create an email account and index a public GitHub repository, or sign in with GitHub for private repository access. Open the ready index and expand **Repository outline** to inspect coverage, files and symbols. Ask the assistant to explain a named function and highlight its definition.

The worker requires at least 50% of recognized programming-source files to use Python, JavaScript or TypeScript. HTML, CSS, documents and assets are excluded from that denominator. The GUI worker reads up to 5,000 supported source files and 1,000 context files, subject to a 128 MB aggregate read budget and a 2 MB per-file limit. Graph snapshots support up to 60,000 nodes and 400,000 edges. The repository outline reports source skips, parser recovery and unresolved route handlers. Static resolution follows provable lexical and import bindings. Reflection, runtime registration and dynamically selected receivers can produce unresolved relationships. Enrichment coverage reports how many nodes received a validated answer. A partial result remains inspectable. Worker jobs persist under `devatlas-worker/.devatlas-state/` by default.

For an existing hosted database, apply [the index run-tracking migration](drizzle/0004_index_analysis_run.sql) before upgrading the frontend and worker together.

## Run the CLI workflow

Install the dependencies in the two packages (`npm ci` in root and `devatlas-worker/`). Use the CLI straight from a checkout, or run `npm link` in `devatlas-worker/` to register the `devatlas` command.

```sh
node devatlas-worker/bin/devatlas.mjs help
node devatlas-worker/bin/devatlas.mjs doctor .
node devatlas-worker/bin/devatlas.mjs analyze .
node devatlas-worker/bin/devatlas.mjs status .
node devatlas-worker/bin/devatlas.mjs enrich .
node devatlas-worker/bin/devatlas.mjs chat .
node devatlas-worker/bin/devatlas.mjs serve . --no-open
```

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
npm run test:local -- fixtures/express-app --json
```

The root suite includes `npm run verify-gold`: nine fixture pipelines (`stage1`, `stage2`, `stage3`, `staticResult`, and `worker` snapshots), the complete demo graph, worker contract (`api-worker.json`), and Next.js API contracts (`api-local.json`, `api-signed-out.json`) are compared byte-for-byte against `devatlas-worker/fixtures/__gold__/`. The [verifier](scripts/verify-gold.mts) only emits a single-fixture amendment candidate outside the fixture tree for review.
