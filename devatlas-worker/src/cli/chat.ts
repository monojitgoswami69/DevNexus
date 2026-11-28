import { createRequire } from "node:module";
import type { GraphData } from "../../../shared/graph-types";

const require = createRequire(import.meta.url);
const { processQuery } = require("../../../lib/chatEngine.ts") as typeof import("../../../lib/chatEngine");

export type ChatHistory = { role: "user" | "bot"; text: string }[];

export function hasSarvamKey(): boolean {
  return Boolean(process.env.SARVAM_API_KEY?.trim());
}

export async function answerGraphQuestion(query: string, history: ChatHistory, graph: GraphData, signal?: AbortSignal) {
  const text = query.trim();
  if (!text || text.length > 4000) throw new Error("Enter a question between 1 and 4,000 characters.");
  return processQuery(text, history.slice(-6), graph, { localOnly: !hasSarvamKey(), ...(signal ? { signal } : {}) });
}
