# Working in DevGraph

Coordinate work from the main agent. Delegate token-heavy source reading to Luna subagents with high reasoning. Give each a distinct area and ask for a short summary with file pointers. For coding, use Luna for well-scoped changes and Sol when the change needs more complex reasoning. The main agent integrates the work and verifies the result.

## Where to start

DevGraph turns a local directory or GitHub repository into a graph that users can explore and query. The root Next.js app uses the stateful GUI worker in `devatlas-worker/`. Tree-sitter extractors and the legacy CLI live in `DevGraph_AI-backend/`. Each directory is its own npm package. See `README.md` for setup, commands, environment variables and local service ports.

| Change area | Start here |
| --- | --- |
| Console and indexing | `app/console/_hooks/useConsoleModel.ts` coordinates console actions. `useIndexPolling.ts` follows the job. `app/api/analyze/route.ts` checks ownership and proxies requests to the worker. |
| Analyzer and CLI | `devatlas-worker/src/server.ts` starts the GUI worker, `worker.ts` persists jobs, `static-graph.ts` runs extraction and `enrichment.ts` runs the model pass. The shared extractors are under `DevGraph_AI-backend/src/lib/pipeline/`. The current CLI starts at `devatlas-worker/src/cli/main.ts` with graph navigation in `tui.ts` and local web startup in `serve.ts`. The legacy CLI entry point is `DevGraph_AI-backend/src/cli/devgraph.ts`. |
| Auth and persistence | `auth.ts` and `lib/session.ts` handle identity. `lib/repo.ts` selects the storage implementation at import time. CLI local mode uses `lib/localStore.ts` and a JSON file. Hosted and PostgreSQL-backed demo indexes use `lib/cloudRepo.ts` and the Drizzle schema in `lib/schema.ts`. |
| Explorer | `app/explorer/_hooks/useGraphWorkspace.ts` loads indexed snapshots through the authorized graph endpoint. `lib/graphStore.ts` exposes graph state, selectors and queries from `lib/graph/`. Rendering lives in `app/explorer/_components/`. |
| Chat | `components/ChatBotPanel.tsx` sends the query and conversation history to `app/api/chat/route.ts` in Next.js. `lib/chatRequest.ts` validates the request and selects demo or indexed context. `lib/chatEngine.ts` answers graph queries locally or through Gemini. |

## Cross-package behavior

- A job can publish a usable static graph while history and AI enrichment are still pending. The analyzer's `wait: true` returns after the static phase. Consumers needing the enriched graph follow the job to terminal status.
- Both polling and analyzer callbacks update an index. For changes to completion or persistence, trace `app/api/analyze/route.ts`, `app/api/indexes/[id]/pipeline/route.ts`, `lib/jobContract.ts` and `lib/pipelineStatus.ts`. A failed reindex preserves the last valid snapshot.
- Graph shape spans packages. Check the analyzer's public types in `DevGraph_AI-backend/src/lib/types.ts`, the web parser in `lib/graphValidation.ts` and the fixture snapshots when changing node or edge semantics.

## Verification

- In the root package, `npm test` covers web logic, chat, local storage and gold snapshots. `npm run verify-gold` is the focused cross-package check for fixture graphs, demo data and API contracts. Its local test server requires loopback access and the harness uses dependencies from both packages.
- In `devatlas-worker/`, `npm test` covers compatibility, job persistence, Gemini enrichment and framework fixtures. `npm run build` type-checks the worker.
- In `DevGraph_AI-backend/`, `npm test` covers parser fixtures, complex graphs, security checks, Gemini cooldown and history. `npm run build` type-checks the analyzer. In the root, `npx tsc --noEmit` type-checks the web app and `npm run build` builds it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
