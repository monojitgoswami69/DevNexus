/**
 * GET /api/health — liveness probe for Render / container orchestration.
 */

import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ status: "healthy", service: "DevGraph AI Backend" });
});
