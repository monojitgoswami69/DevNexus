import express from "express";
import type { Request, Response } from "express";
import { getUserProfile, registerUser } from "./user-service";

const router = express.Router();

async function getUserRoute(req: Request, res: Response) {
  const user = await getUserProfile(String(req.headers.authorization ?? ""), String(req.params.id));
  return res.json(user);
}

async function createUserRoute(req: Request, res: Response) {
  const user = await registerUser(String(req.headers.authorization ?? ""), req.body.email);
  return res.status(201).json(user);
}

function makeHandler() {
  return async function generatedHandler(_req: Request, res: Response) {
    return res.status(202).json({ ok: true });
  };
}

router.get("/users/:id", getUserRoute);
router.post("/users", createUserRoute);
router.patch("/factory", makeHandler());

export default router;
