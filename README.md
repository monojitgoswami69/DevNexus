# DevAtlas

## Run the hackathon demo

From the checkout with dependencies installed, run:

```sh
node devatlas-worker/bin/devatlas.mjs serve --demo
```

The worker indexes the bundled Developer Portal source and opens the resulting graph in a temporary local workspace. The demo works without GitHub sign-in, a database, or a Sarvam key. With `SARVAM_API_KEY` configured, chat uses DeepSeek V4.1 Flash 1017. Add `--no-open` to print the explorer URL, or `--enrich` to analyze the demo nodes in the background.

1. Ask **What depends on validateToken?** The explorer highlights the function. Follow the upstream call chain through the user service and route handlers to see which endpoints a change reaches.
2. Ask **What does getUser depend on?** Open the matched node and inspect its database relationship and source location.
3. Switch to the terminal and explore the same repository.

```sh
node devatlas-worker/bin/devatlas.mjs tui DevGraph_AI-backend/fixtures/complex-app
```

## Run the web GUI

The Next.js console handles identity and graph access. The stateful Node worker in `devatlas-worker/` clones and reads repositories, builds the static graph and analyzes nodes in dependency order. It uses Tree-sitter and framework extractors from the original analyzer package.

1. Install dependencies with `npm ci` in the root, `DevGraph_AI-backend/` and `devatlas-worker/`.
2. Start the local database with `docker compose -p devatlas-demo up -d --wait db`. In a root `.env.local` set `DATABASE_DRIVER=postgres`, `DATABASE_URL=postgres://devgraph:devgraph@127.0.0.1:5432/devgraph`, `AUTH_URL=http://localhost:3000` and a random `AUTH_SECRET`. Hosted deployments can use Neon with `DATABASE_DRIVER=neon`.
3. Set `BACKEND_API_URL=http://127.0.0.1:3001`, `DEVGRAPH_FRONTEND_URL=http://localhost:3000` and separate random values for `BACKEND_API_TOKEN` and `DEVGRAPH_INTERNAL_SECRET`. Configure `SARVAM_API_KEY` and optionally `SARVAM_MODEL`. GitHub OAuth also requires `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
4. For a fresh local database, run `node --env-file=.env.local node_modules/drizzle-kit/bin.cjs push` from the root. From `devatlas-worker/`, run `node --env-file-if-exists=../.env --env-file=../.env.local --import tsx src/server.ts`. This gives `.env.local` precedence over `.env`, as in Next.js. From the root, run `npm run dev -- --hostname 127.0.0.1 --port 3000`.
5. Open [the console](http://localhost:3000/console), create an email account and index a public GitHub repository, or sign in with GitHub for private repository access. Open the ready index and expand **Repository outline** to inspect coverage, files and symbols. Ask the assistant to explain a named function and highlight its definition.

The worker requires at least 50% of recognized programming-source files to use Python, JavaScript or TypeScript. HTML, CSS, documents and assets are excluded from that denominator. The GUI worker reads up to 5,000 supported source files and 1,000 context files, subject to a 128 MB aggregate read budget and a 2 MB per-file limit. Graph snapshots support up to 60,000 nodes and 400,000 edges. The repository outline reports source skips, parser recovery and unresolved route handlers. Static resolution follows provable lexical and import bindings. Reflection, runtime registration and dynamically selected receivers can produce unresolved relationships. Enrichment coverage reports how many nodes received a validated answer. A partial result remains inspectable. Worker jobs persist under `devatlas-worker/.devatlas-state/` by default.

For an existing hosted database, apply [the index run-tracking migration](drizzle/0004_index_analysis_run.sql) before upgrading the frontend and worker together.

## Run the terminal explorer

Install the dependencies in the three packages using the steps above. Use the CLI straight from a checkout, or run `npm link` in `devatlas-worker/` to register the `devatlas` command.

```sh
node devatlas-worker/bin/devatlas.mjs tui DevGraph_AI-backend/fixtures/express-app
node devatlas-worker/bin/devatlas.mjs analyze /absolute/project/path --json
node devatlas-worker/bin/devatlas.mjs chat /absolute/project/path "What depends on listOrders?"
node devatlas-worker/bin/devatlas.mjs serve --no-open
```

The terminal explorer indexes the current directory if you omit the path. Use **↑/↓** to move, **Enter** to open a node, **/** to search, **f** to filter by node type, **u/d** to follow incoming or outgoing edges, and **c** to ask the graph a question. Press **Enter** on a chat reply to open its referenced node and **q** to quit. Redirected input supports commands such as `search listOrders`, `open 1`, `upstream`, and `chat What depends on listOrders?`.

`devatlas config init` creates `~/.devatlas/config.json`. Set `sarvamApiKey` there or provide `SARVAM_API_KEY` in the shell to use Sarvam for chat. If your key is in the checkout’s `.env`, pass `node --env-file=.env devatlas-worker/bin/devatlas.mjs` followed by the command and its arguments. The chat tool reads the graph. If you explicitly pass `--enrich`, the worker sends bounded source excerpts to Sarvam for per-node analysis. Local graph chat and static indexing work without a key. Set `SARVAM_ENRICHMENT_MAX_REQUESTS` to cap paid enrichment attempts per job, including retries. The worker reports partial coverage when it reaches that cap. Set `DEVATLAS_HOME` to an absolute directory to override the config and local data root.

`devatlas serve` opens the console at [http://127.0.0.1:4321/console](http://127.0.0.1:4321/console). Paste a local directory path to index it and open it in the browser explorer. The local worker and web server bind to loopback and use their own data directory. Use `--port N` for another port, `--no-open` to skip opening the browser, or `--start` to build and run a production copy. The local browser worker builds static graphs by default. Use `serve --enrich` to enable per-node Sarvam analysis for that session. Press **Ctrl+C** to stop both services.

## Original CLI and analyzer reference


DevGraph turns a GitHub repository or a local source directory into a graph you can explore and ask questions about. Use the **CLI** for a terminal report or a private, local web workspace. Use the **web app** for GitHub sign-in, database-backed indexes and sharing. Both run the same analyzer and explorer. [CLI dispatch](DevGraph_AI-backend/src/cli/devgraph.ts#L16-L44) · [Storage selection](lib/repo.ts#L66-L90) · [Explorer loading](app/explorer/_hooks/useGraphWorkspace.ts#L5-L79)

## Install from a checkout

Use Node.js, npm and Git. This checkout was verified with Node 26.13.1 and npm 11.20.0. Run the following **once in the repository root and once in `DevGraph_AI-backend/`**. They are separate npm packages; the CLI serves the UI from this checkout. [Web package](package.json#L9-L18) · [Backend package](DevGraph_AI-backend/package.json#L12-L42) · [UI resolution](DevGraph_AI-backend/src/cli/serve.ts#L39-L42)

```sh
npm ci
```

## Run locally with the CLI

In `DevGraph_AI-backend/`, link the command:

```sh
npm link
```

From any directory, start the local web workspace:

```sh
devgraph serve --no-open
```

Open **http://127.0.0.1:4321/console**. Paste an absolute project path to index it, then open its graph. The UI and analyzer listen on loopback, on ports **4321** and **4322** by default. The first start builds the UI if needed. Local mode supplies a single user; it needs neither GitHub OAuth nor Neon. Indexes are stored in `~/.devgraph/data.json` by default. Gemini and GitHub history are optional network services; the initial UI build also uses Google Fonts. [Serve lifecycle and flags](DevGraph_AI-backend/src/cli/serve.ts#L23-L36) · [Child and UI](DevGraph_AI-backend/src/cli/serve.ts#L76-L163) · [Local listener](DevGraph_AI-backend/src/server.ts#L15-L28) · [File store](lib/localStore.ts#L71-L120) · [Fonts](app/layout.tsx#L1-L18)

For a terminal-only example, run this from `DevGraph_AI-backend/`:

```sh
DEVGRAPH_DISABLE_DOTENV=1 devgraph analyze "$PWD/fixtures/express-app" --full
```

The fixture produces **19 nodes and 35 edges**. The example skips the backend's env files; existing shell variables still apply. An absolute directory or GitHub HTTP URL is accepted. Relative names resolve against the configured projects root. `--full` waits for background enrichment; `--out` writes a JSON graph file. To create or inspect the machine configuration:

```sh
devgraph config
```

Config fields are `port`, `openBrowser` and `projectsRoot`. [Config defaults and location](DevGraph_AI-backend/src/cli/config.ts#L11-L60) · [Target resolution](DevGraph_AI-backend/src/cli/devgraph.ts#L24-L44) · [Analyze output](DevGraph_AI-backend/src/cli/analyze-cmd.ts#L60-L96)

## Run the web version with the legacy analyzer

Configure the root package from [.env.example](.env.example) and the analyzer separately from [DevGraph_AI-backend/.env.example](DevGraph_AI-backend/.env.example). For signed-in use, supply a GitHub OAuth app and a Neon PostgreSQL database matching [the schema](lib/schema.ts#L4-L47). The GitHub callback path is `/api/auth/callback/github`; register it on the public frontend origin. The [Drizzle configuration](drizzle.config.ts#L3-L9) points at the same schema. [OAuth configuration](auth.ts#L6-L48) · [Auth route](app/api/auth/%5B...nextauth%5D/route.ts#L1-L3)

**Terminal 1**, in `DevGraph_AI-backend/`:

```sh
npm run dev
```

**Terminal 2**, in the repository root:

```sh
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Open **http://127.0.0.1:3000**. The browser uses the Next.js frontend; the server-side analysis proxy targets the Express daemon on port **3001** by default. `/console` manages indexes, `/explorer?demo=1` opens the sample graph, and `/explorer?index=<id>` reads an authorized snapshot. The demo contains **74 nodes and 91 edges**; it is distinct from an indexed repository. [Proxy](app/api/analyze/route.ts#L9-L25) · [Console workflow](app/console/_hooks/useIndexPolling.ts#L22-L74) · [Explorer](app/explorer/_hooks/useGraphWorkspace.ts#L16-L51) · [Demo integrity test](scripts/test-system.mts#L13-L17)

### Configuration by service

| Service | Setting | Purpose |
|---|---|---|
| Web | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `AUTH_SECRET`, `DATABASE_URL` | GitHub sign-in, Auth.js session signing and database access. The GitHub token stays server-side. [Provider/session](auth.ts#L22-L71) · [Database client](lib/db.ts#L8-L17) |
| Web | `BACKEND_API_URL`, `BACKEND_API_TOKEN` | Analyzer origin and optional bearer in development. Match the analyzer token in production. [Proxy request](app/api/analyze/route.ts#L77-L91) |
| Web | `SARVAM_API_KEY` | Optional model-backed chat. Anonymous demo chat uses local graph queries. [Request policy](lib/chatRequest.ts#L27-L39) · [Model/fallback](lib/chatEngine.ts#L678-L695) |
| Analyzer | `PORT`, `BACKEND_API_TOKEN` | Listen port and service authentication. Standalone production rejects analyze requests without a configured token. [Listener](DevGraph_AI-backend/src/server.ts#L15-L28) · [Authorization](DevGraph_AI-backend/src/routes/analyze.ts#L22-L29) |
| Analyzer | `GEMINI_API_KEY` or `GEMINI_API_KEYS`, `GEMINI_MODEL`, `GITHUB_TOKEN` | Optional node analysis and GitHub history requests. The comma-separated key list takes precedence over the single key. [Gemini client](DevGraph_AI-backend/src/lib/pipeline/gemini-client.ts#L23-L48) · [History](DevGraph_AI-backend/src/lib/pipeline/repo-fetch.ts#L417-L450) |
| Analyzer | `CORS_ORIGIN`, `FRONTEND_URL`, `DEVGRAPH_LOCAL_ANALYSIS` | Allowed browser origins and the local-path gate. Local paths are off by default in production; the CLI enables them for its loopback daemon. [CORS](DevGraph_AI-backend/src/app.ts#L18-L48) · [Path validation](DevGraph_AI-backend/src/lib/pipeline/repo-fetch.ts#L283-L315) |
| Both | `DEVGRAPH_INTERNAL_SECRET`; `DEVGRAPH_FRONTEND_URL` on analyzer only | Signed status and graph callbacks. Set the same secret on both hosted services. The CLI generates its own per-instance value. [Sender](DevGraph_AI-backend/src/lib/pipeline/orchestrator.ts#L405-L435) · [Receiver](app/api/indexes/%5Bid%5D/pipeline/route.ts#L8-L32) · [CLI](DevGraph_AI-backend/src/cli/serve.ts#L82-L102) |
| Local | `DEVGRAPH_LOCAL_DATA_DIR`, `DEVGRAPH_DISABLE_DOTENV` | Override local data storage or skip the backend's dotenv files. [Data directory](lib/mode.ts#L42-L47) · [Env loader](DevGraph_AI-backend/src/env-load.ts#L12-L20) |

## How a graph reaches the explorer

1. **Start.** The frontend verifies the session and index ownership, then forwards the request. Express validates the GitHub URL or readable local directory, creates an in-memory job and normally returns `202` with a job ID. [Web boundary](app/api/analyze/route.ts#L21-L95) · [Analyzer endpoint](DevGraph_AI-backend/src/routes/analyze.ts#L52-L116)
2. **Build.** `fetch → stage1_ast → stage2_classify → stage3_verify → persist` produces the static graph. The analyzer shallow-clones GitHub repos or reads local directories. Tree-sitter loads JavaScript, TypeScript, TSX and Python grammars. The graph schema supports 17 node types and 17 relationship labels. [Source intake](DevGraph_AI-backend/src/lib/pipeline/repo-fetch.ts#L323-L404) · [Grammar files](DevGraph_AI-backend/src/lib/pipeline/ast-engine.ts#L17-L22) · [Validation sets](lib/graphValidation.ts#L4-L16)
3. **Enrich.** `commit_history → ai_analysis` follows the static result. GitHub history is bounded; unavailable history need not fail a job. Gemini can be skipped when no key is configured. Poll to terminal status for the enriched result: even the analyzer's `wait: true` returns after static processing, not necessarily after enrichment. [Stage order](DevGraph_AI-backend/src/lib/pipeline/orchestrator.ts#L68-L81) · [Background handoff](DevGraph_AI-backend/src/lib/pipeline/orchestrator.ts#L341-L379) · [History limit](DevGraph_AI-backend/src/lib/pipeline/repo-fetch.ts#L424-L453)
4. **Persist and explore.** Signed callbacks or authorized polling update the index. The indexed explorer fetches the validated graph for its owner or a user with shared access. Chat validates the supplied graph and history; with a model key it can call graph tools, and without one it can answer locally. [Job polling](app/api/analyze/route.ts#L141-L175) · [Snapshot route](app/api/indexes/%5Bid%5D/graph/route.ts#L21-L47) · [Chat route](app/api/chat/route.ts#L7-L28) · [Tool dispatch](lib/chatEngine.ts#L498-L548)

The Express health probe is `GET /api/health`. Its analyze and cancel routes are service APIs; the similarly named Next routes apply end-user authorization. The frontend is built as Next.js, while the analyzer runs as a persistent Node process. [Express mounts](DevGraph_AI-backend/src/app.ts#L59-L65) · [Health response](DevGraph_AI-backend/src/routes/health.ts#L7-L11) · [Render service settings](DevGraph_AI-backend/render.yaml#L1-L15)

## Verify a checkout

In the **repository root**:

```sh
npm run lint
npx tsc --noEmit
npm test
npm run build
```

In **`DevGraph_AI-backend/`**:

```sh
npm run build
npm run lint
npm test
npm run test:local -- fixtures/express-app
```

The backend build is a type check. Its tests run parser fixtures, a complex graph and security assertions; the last command prints the fixture's stage counts without model credentials. [Root scripts](package.json#L9-L18) · [Analyzer scripts](DevGraph_AI-backend/package.json#L12-L22) · [Fixture harness](DevGraph_AI-backend/scripts/run-local.mts#L22-L37)

The root suite includes `npm run verify-gold`: nine fixture pipelines, the complete demo graph and three API contract snapshots are compared byte-for-byte. The [verifier](scripts/verify-gold.mts) only emits a single-fixture amendment candidate outside the fixture tree for review.
