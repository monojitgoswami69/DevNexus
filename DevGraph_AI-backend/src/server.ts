/**
 * DevGraph AI — standalone codebase analysis service.
 *
 * This is a long-running Express server, not a serverless function, because
 * the pipeline makes many sequential Gemini calls and loads tree-sitter WASM
 * grammars that persist across requests. Deploy to Render, Railway, Fly.io,
 * or any container host.
 */

// Must be the first import: ESM evaluates static imports before entrypoint
// body code, so dotenv files have to load before any service module reads env.
import "./env-load";
import { buildApp } from "@/app";

const app = buildApp();
const PORT = parseInt(process.env.PORT ?? "3001", 10);
const local = process.env.DEVGRAPH_LOCAL === "1";

app.listen({ port: PORT, host: local ? "127.0.0.1" : undefined }, (error?: Error) => {
  if (error) {
    console.error(`BACKEND_LISTEN_FAILED: could not listen on port ${PORT}`);
    process.exitCode = 1;
    return;
  }
  console.log(`DevGraph AI Backend listening on ${local ? "127.0.0.1" : ""}:${PORT}`);
  if (!local && process.env.NODE_ENV === "production" && !process.env.BACKEND_API_TOKEN) {
    console.warn("BACKEND_API_TOKEN is not set — /api/analyze rejects all requests in production. Set it to a shared secret and send it as a Bearer token.");
  }
});
