import { writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { compactGraph } from "../../../shared/compact-graph";
import { analyzeRepository } from "./analyze";
import { answerGraphQuestion, hasSarvamKey } from "./chat";
import { initConfig, loadConfig } from "./config";

const usage = `DevAtlas

  devatlas tui [path|GitHub URL] [--enrich]        Browse a workspace (default: current folder)
  devatlas analyze [path|GitHub URL] [--json] [--out FILE] [--enrich]
  devatlas chat [path|GitHub URL] <question>       Ask a graph question (default: current folder)
  devatlas serve [path] [--demo] [--port N] [--no-open] [--dev|--start] [--enrich]
  devatlas config [init]                          Show settings or create config.json
  devatlas help

Paths default to the current directory. A local workspace needs no sign-in.
Graph chat works locally. Set SARVAM_API_KEY or configure sarvamApiKey for
model-backed chat. --enrich requests Sarvam analysis for every node.
`;

function terminalText(value: string) {
  return stripVTControlCharacters(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || ["help", "--help", "-h"].includes(command) || args.includes("--help")) {
    process.stdout.write(usage);
    return;
  }
  if (command === "version" || command === "--version") {
    console.log("DevAtlas CLI 1.0.0");
    return;
  }
  if (!["config", "serve", "tui", "chat", "analyze"].includes(command)) {
    throw new Error(`Unknown command '${command}'. Run devatlas help.`);
  }
  const config = await loadConfig();
  if (command === "config") {
    if (args.length > 1 || (args.length === 1 && args[0] !== "init")) throw new Error("Usage: devatlas config [init]");
    if (args[0] === "init") await initConfig(config);
    console.log(terminalText(config.path));
    console.log(`Port: ${config.port}\nOpen browser: ${config.openBrowser}\nSarvam: ${hasSarvamKey() ? "configured" : "not configured"}`);
    return;
  }
  if (command === "serve") {
    const { runServe } = await import("./serve");
    await runServe(args, process.env, config);
    return;
  }

  const options = {
    ...(command !== "chat" ? { enrich: { type: "boolean" } as const } : {}),
    ...(command === "analyze" ? { json: { type: "boolean" } as const, out: { type: "string" } as const } : {}),
  };
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true });
  const [target, questionWords] = command === "chat"
    ? positionals.length === 1
      ? [".", positionals]
      : [positionals[0] ?? ".", positionals.slice(1)]
    : [positionals[0] ?? ".", positionals.slice(1)];
  if (command === "chat" ? !questionWords.length : questionWords.length > 0) {
    throw new Error(command === "chat" ? "Usage: devatlas chat [path|GitHub URL] <question>" : "Pass a single repository path or URL.");
  }
  const workspace = target === "." ? basename(process.cwd()) : basename(resolve(target));
  if (values.enrich && !hasSarvamKey()) throw new Error("Set SARVAM_API_KEY or sarvamApiKey in devatlas config before using --enrich.");

  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once("SIGINT", abort);
  process.once("SIGTERM", abort);
  console.error(`Indexing ${terminalText(workspace)} (${terminalText(target)})…`);
  const { graph, summary } = await analyzeRepository({
    target, home: config.home, enrich: values.enrich === true, signal: controller.signal,
    onEnrichmentProgress(done, total, analyzed) {
      if (done === total || done % 25 === 0) console.error(`Sarvam analyzed ${analyzed}/${total} nodes (${done} attempted).`);
    },
  }).finally(() => {
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
  });

  if (command === "chat") {
    const result = await answerGraphQuestion(questionWords.join(" "), [], graph);
    console.log(terminalText(result.answer));
    if (result.highlightedNodeId) console.log(`\nNode: ${terminalText(result.highlightedNodeId)}`);
    return;
  }
  if (command === "tui") {
    const modeLabel = [
      hasSarvamKey() ? "Sarvam agentic chat" : "local graph chat",
      graph.embeddings ? `${graph.embeddings.dims}d RAG` : undefined,
    ].filter(Boolean).join(" + ");
    console.error(`${workspace} · ${graph.nodes.length} nodes, ${graph.edges.length} edges · ${modeLabel}`);
    const { runTui } = await import("./tui");
    await runTui(graph, workspace);
    return;
  }

  const outputPath = typeof values.out === "string" ? values.out : undefined;
  if (outputPath || values.json) {
    const json = `${JSON.stringify(compactGraph({ ...graph, summary }), null, 2)}\n`;
    if (outputPath) {
      await writeFile(outputPath, json, { flag: "wx" });
      console.error(`Graph written to ${terminalText(outputPath)}`);
    }
    if (values.json) {
      process.stdout.write(json);
      return;
    }
  }
  console.log(`${graph.nodes.length} nodes, ${graph.edges.length} edges · ${summary.functions} functions, ${summary.endpoints} routes`);
  if (graph.enrichment) console.log(`Sarvam analyzed ${graph.enrichment.analyzed}/${graph.enrichment.total} nodes.`);
  for (const notice of graph.truncations ?? []) console.log(terminalText(notice.detail));
}

main().catch(error => {
  if (error instanceof Error && error.name === "AbortError") {
    process.exitCode = 130;
    return;
  }
  console.error(terminalText(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
