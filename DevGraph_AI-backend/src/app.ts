/**
 * Express app factory.
 *
 * The standalone daemon and the CLI's child daemon use the same app.
 * In local mode the parent serves Next.js and proxies analysis to the child.
 */

import "./env-load";
import express from "express";
import cors from "cors";
import { analyzeRouter } from "@/routes/analyze";
import { healthRouter } from "@/routes/health";

export function buildApp(options: { rootJson?: boolean } = {}): express.Express {
  const app = express();

  /**
   * Browser origins allowed to call this service directly. Server-to-server
   * requests (the Next.js proxy) carry no Origin header and are always accepted.
   *
   * Default is an explicit allow-list rather than `*` — an open analysis API
   * paired with no BACKEND_API_TOKEN would let any web page start clone jobs.
   * Set CORS_ORIGIN="*" (or a comma-separated list) to widen it deliberately.
   */
  function allowedOrigins(): string[] {
    const configured = (process.env.CORS_ORIGIN ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (configured.length) return configured;
    return [
      process.env.FRONTEND_URL,
      "http://localhost:3000",
      "https://devgraph-ai.vercel.app",
    ].filter((origin): origin is string => Boolean(origin));
  }

  app.use(cors({
    origin: (origin, callback) => {
      const allowed = allowedOrigins();
      if (!origin || allowed.includes("*") || allowed.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
  }));

  // Lightweight request log — one line per request with duration and status.
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - startedAt}ms)`);
    });
    next();
  });

  // Only the analysis routes consume JSON request bodies.
  app.use("/api/analyze", express.json({ limit: "20mb" }));

  app.use("/api/analyze", analyzeRouter);
  app.use("/api/health", healthRouter);

  if (options.rootJson !== false) {
    app.get("/", (_req, res) => {
      res.json({
        service: "DevGraph AI Backend",
        status: "running",
        endpoints: {
          "POST /api/analyze": "Start a codebase analysis job",
          "GET  /api/analyze?job_id=": "Poll job status",
          "GET  /api/health": "Health check",
        },
      });
    });
  }

  return app;
}
