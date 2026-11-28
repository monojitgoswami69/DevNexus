import { resolve } from "node:path";
import { indexCallback, workerServer } from "./http";
import { JobWorker } from "./worker";

const production = process.env.NODE_ENV === "production";
const token = process.env.BACKEND_API_TOKEN;
const host = process.env.HOST ?? (production ? "0.0.0.0" : "127.0.0.1");
const port = Number(process.env.PORT ?? 3001);
const frontend = process.env.DEVGRAPH_FRONTEND_URL;
const secret = process.env.DEVGRAPH_INTERNAL_SECRET;

if (production && !token) throw new Error("BACKEND_API_TOKEN is required in production.");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a TCP port.");
const worker = new JobWorker({
  stateDir: resolve(process.env.DEVATLAS_STATE_DIR ?? ".devatlas-state"),
  ...(frontend && secret ? { report: indexCallback(frontend, secret) } : {}),
});
await worker.initialize();
workerServer(worker, {
  ...(token ? { token } : {}),
  allowLocal: !production && process.env.DEVGRAPH_LOCAL_ANALYSIS === "1",
}).listen(port, host, () => console.log(`DevAtlas worker listening on ${host}:${port}`));
