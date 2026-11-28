import express from "express";
import type { Request, Response } from "express";
import * as userService from "./user-service";

const namespaceRouter = express.Router();

async function namespaceHandler(req: Request, res: Response) {
  const user = await userService.getUserProfile(String(req.headers.authorization ?? ""), String(req.params.id));
  return res.json(user);
}

namespaceRouter.get("/namespace/:id", namespaceHandler);

export { namespaceRouter };
