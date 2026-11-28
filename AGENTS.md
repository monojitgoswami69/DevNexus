# Working in DevGraph

Coordinate work from the main agent. Delegate token-heavy source reading to Luna subagents with high reasoning. Give each a distinct area and ask for a short summary with file pointers. For coding, use Luna for well-scoped changes and Sol when the change needs more complex reasoning. The main agent integrates the work and verifies the result.

## Where to start

DevAtlas turns a local directory or GitHub repository into a graph that users can explore and query. The root Next.js app communicates with the stateful Node worker in `devatlas-worker/`, and both share graph types, validation primitives, and wire constants in `shared/`. Each application (`./` and `devatlas-worker/`) is its own npm package. See `README.md` for setup, commands, environment variables and local service ports.

| Change area | Start here |
| --- | --- |
| Console and indexing | `app/console/_hooks/useConsoleModel.ts` coordinates console actions. `useIndexPolling.ts` follows the job. `app/api/analyze/route.ts` checks ownership and proxies requests to the worker. |
| Worker, parser, and CLI | `devatlas-worker/src/server.ts` starts the GUI worker, `http.ts` serves the HTTP API, `worker.ts` persists jobs, `repository.ts` handles cloning/intake, `static-graph.ts` runs extraction, `enrichment.ts` runs the Sarvam pass, and `src/pipeline/` holds Tree-sitter AST parsing, classification, and Stage 3 verification. The CLI starts at `devatlas-worker/src/cli/main.ts` with graph navigation in `tui.ts` and isolated local web startup in `serve.ts`. |
| Shared contract | `shared/graph-types.ts`, `shared/http-methods.ts`, `shared/relationships.ts`, `shared/graph-limits.ts`, `shared/compact-graph.ts`, `shared/graph-validation.ts`, `shared/job-wire.ts`, and `shared/wire.ts` define the dependency-free wire types, limits, and validation shared between Next.js and `devatlas-worker/`. |
| Auth and persistence | `auth.ts` and `lib/session.ts` handle identity. `lib/repo.ts` selects the storage implementation at import time. CLI local mode uses `lib/localStore.ts` and a JSON file. Hosted and PostgreSQL-backed demo indexes use `lib/cloudRepo.ts` and the Drizzle schema in `lib/schema.ts`. |
| Explorer | `app/explorer/_hooks/useGraphWorkspace.ts` loads indexed snapshots through the authorized graph endpoint. `lib/graphStore.ts` exposes graph state, selectors and queries from `lib/graph/`. Rendering lives in `app/explorer/_components/`. |
| Chat | `components/ChatBotPanel.tsx` sends the query and conversation history to `app/api/chat/route.ts` in Next.js. `lib/chatRequest.ts` validates the request and selects demo or indexed context. `lib/chatEngine.ts` answers graph queries locally or through Sarvam (`lib/sarvam.ts`). |

## Cross-package behavior

- A job can publish a usable static graph while AI enrichment is still pending. The worker's `wait: true` returns after the static phase (`graph_built`). Consumers needing the enriched graph follow the job to terminal status (`completed`).
- Both polling and worker callbacks update an index. For changes to completion or persistence, trace `app/api/analyze/route.ts`, `app/api/indexes/[id]/pipeline/route.ts`, `shared/job-wire.ts` and `devatlas-worker/src/http.ts`. A failed reindex preserves the last valid snapshot.
- Graph shape spans packages. Check `shared/graph-types.ts`, `shared/graph-validation.ts`, and the snapshots under `devatlas-worker/fixtures/__gold__/` when changing node or edge semantics.

## Verification

- In the root package, `npm test` covers web logic, chat, local storage and gold snapshots. `npm run verify-gold` is the focused cross-package check for fixture graphs, demo data and API contracts. Its local test server requires loopback access and the harness exercises both Next.js and `devatlas-worker/`.
- In `devatlas-worker/`, `npm test` covers compatibility, job persistence, Sarvam enrichment, framework fixtures, CLI, invariants, and parser regression scripts (`test:parser`). `npm run build` type-checks the worker.
- In the root, `npx tsc --noEmit` type-checks the web app and `npm run build` builds it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
