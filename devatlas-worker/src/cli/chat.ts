import { createRequire } from "node:module";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import type { GraphData } from "../../../shared/graph-types";
import { canonicalProjectDir, loadSavedProject } from "./storage";

const require = createRequire(import.meta.url);
const { processQuery } = require("../../../lib/chatEngine.ts") as typeof import("../../../lib/chatEngine");

export type ChatHistory = { role: "user" | "bot"; text: string }[];

export function hasSarvamKey(): boolean {
  return Boolean(process.env.SARVAM_API_KEY?.trim());
}

export async function answerGraphQuestion(query: string, history: ChatHistory, graph: GraphData, signal?: AbortSignal) {
  const text = query.trim();
  if (!text || text.length > 4000) throw new Error("Enter a question between 1 and 4,000 characters.");
  return processQuery(text, history.slice(-6), graph, {
    localOnly: !hasSarvamKey(),
    toolProfile: "cli",
    ...(signal ? { signal } : {}),
  });
}

function formatExposedNode(node: {
  id: string;
  name: string;
  type: string;
  file_path?: string;
  line_range?: { start: number; end: number };
}): string {
  const location = node.file_path
    ? `${node.file_path}${node.line_range ? `:${node.line_range.start}-${node.line_range.end}` : ""}`
    : "no file location";
  return `  • ${node.id} | ${node.name} (${node.type}) | ${location}`;
}

export async function runInteractiveChat(target: string): Promise<void> {
  const projectDir = await canonicalProjectDir(target);
  const saved = await loadSavedProject(projectDir);
  if (!saved) {
    throw new Error(`No saved graph found in ${projectDir}/.devatlas. Run \`devatlas analyze\` first.`);
  }

  const { meta, graph, status } = saved;
  const searchMode = graph.embeddings
    ? `hybrid search (${graph.embeddings.dims}d embeddings)`
    : "graph search (embeddings missing)";
  const modelMode = hasSarvamKey()
    ? "Sarvam agentic chat"
    : "local graph mode (Sarvam API key not configured)";

  console.log(`DevAtlas Chat · ${meta.projectName} (${meta.nodeCount} nodes, ${meta.edgeCount} edges)`);
  console.log(`Mode: ${modelMode} · Retrieval: ${searchMode}`);
  if (status.enriched.state === "partial") {
    console.log(`Enrichment: partial (${status.enriched.analyzed}/${status.enriched.total} nodes${status.enriched.reason ? ` — ${status.enriched.reason}` : ""})`);
  } else if (status.enriched.state === "complete") {
    console.log(`Enrichment: ${status.enriched.analyzed}/${status.enriched.total} nodes enriched`);
  }
  console.log("Type a question, or /exit (Ctrl+D / Ctrl+C) to quit.\n");

  const history: ChatHistory = [];
  const rl = createInterface({ input: stdin, output: stdout, terminal: Boolean(stdin.isTTY && stdout.isTTY) });
  const queuedLines: string[] = [];
  let inputClosed = false;
  let wake: (() => void) | undefined;
  rl.on("line", line => {
    queuedLines.push(line);
    wake?.();
  });
  rl.on("close", () => {
    inputClosed = true;
    wake?.();
  });
  rl.setPrompt("you> ");
  const abortController = new AbortController();
  const onSigint = () => {
    abortController.abort();
    rl.close();
  };
  rl.on("SIGINT", onSigint);
  process.once("SIGINT", onSigint);

  try {
    while (!abortController.signal.aborted) {
      if (!inputClosed) rl.prompt();
      if (queuedLines.length === 0 && !inputClosed) {
        await new Promise<void>(resolve => { wake = resolve; });
        wake = undefined;
      }
      if (abortController.signal.aborted) break;
      const line = queuedLines.shift();
      if (line === undefined) break;
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^\/?(?:exit|quit)$/i.test(trimmed)) break;

      process.stderr.write("Searching graph...\n");
      try {
        const result = await answerGraphQuestion(trimmed, history, graph, abortController.signal);
        console.log(`\ndevatlas>\n${result.answer}`);
        const exposed = result.exposedNodes ?? [];
        if (exposed.length > 0) {
          console.log("\nExposed node(s):");
          for (const node of exposed) console.log(formatExposedNode(node));
        }
        console.log("");
        history.push({ role: "user", text: trimmed }, { role: "bot", text: result.answer });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") break;
        console.error(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
  } finally {
    process.off("SIGINT", onSigint);
    rl.close();
  }
}
