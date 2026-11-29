import { parseArgs, stripVTControlCharacters } from "node:util";
import { analyzeRepository, enrichSavedProject } from "./analyze";
import { hasSarvamKey, runInteractiveChat } from "./chat";
import { initConfig, loadConfig } from "./config";
import { runDoctor } from "./doctor";
import { canonicalProjectDir, inspectProjectStatus } from "./storage";

const usage = `DevAtlas CLI

Commands:
  devatlas help                        Show commands, requirements, and example workflow
  devatlas doctor [path]               Check Node/Git, writable storage, embeddings, and Sarvam setup
  devatlas config [init]               Show config path/settings or create private config.json
  devatlas analyze [path] [--enrich]   Analyze project (default: .), save graph + embeddings (+ optional Sarvam)
  devatlas status [path]               Show Analyzed, Embedded, and Enriched status for a project
  devatlas enrich [path]               Enrich an already saved graph with Sarvam (requires SARVAM_API_KEY)
  devatlas chat [path]                 Open multi-turn terminal chat over the saved graph + embeddings
  devatlas serve [path] [--port N]     Open the saved graph in the browser Explorer (requires saved graph)
                       [--no-open] [--dev|--start]

Example workflow:
  devatlas doctor .
  devatlas analyze .
  devatlas status .
  devatlas enrich .          # optional (requires SARVAM_API_KEY or sarvamApiKey)
  devatlas chat .
  devatlas serve .
`;

function terminalText(value: string) {
  return stripVTControlCharacters(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

function formatStatus(status: Awaited<ReturnType<typeof inspectProjectStatus>>): string {
  const lines = [`Project: ${status.projectDir}`];
  if (status.analyzed.state === "complete") {
    lines.push(
      `  ✓ Analyzed: ${formatNumber(status.analyzed.nodeCount ?? 0)} nodes, ${formatNumber(status.analyzed.edgeCount ?? 0)} edges (graph ${status.analyzed.graphId})`,
    );
  } else if (status.analyzed.state === "stale") {
    lines.push("  Analyzed: stale (current sources do not match the saved analysis; run `devatlas analyze`)");
  } else {
    lines.push("  Analyzed: missing (run `devatlas analyze`)");
  }

  if (status.embedded.state === "complete") {
    lines.push(`  ✓ Embedded: ${formatNumber(status.embedded.covered)}/${formatNumber(status.embedded.total)} nodes (${status.embedded.dims}d)`);
  } else if (status.embedded.state === "partial") {
    lines.push(`  Embedded: partial (${formatNumber(status.embedded.covered)}/${formatNumber(status.embedded.total)} nodes)`);
  } else if (status.embedded.state === "stale") {
    lines.push("  Embedded: stale (run `devatlas analyze`)");
  } else {
    lines.push("  Embedded: missing");
  }

  if (status.enriched.state === "complete") {
    lines.push(`  ✓ Enriched: ${formatNumber(status.enriched.analyzed)}/${formatNumber(status.enriched.total)} nodes`);
  } else if (status.enriched.state === "partial") {
    const reason = status.enriched.reason ? ` — ${status.enriched.reason}` : "";
    lines.push(`  Enriched: partial (${formatNumber(status.enriched.analyzed)}/${formatNumber(status.enriched.total)} nodes${reason})`);
  } else if (status.enriched.state === "stale") {
    lines.push(status.analyzed.state === "stale"
      ? "  Enriched: stale (run `devatlas analyze --enrich`)"
      : "  Enriched: stale (run `devatlas enrich`)");
  } else {
    lines.push("  Enriched: missing");
  }
  return lines.join("\n");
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
  if (!["doctor", "config", "analyze", "status", "enrich", "chat", "serve"].includes(command)) {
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

  if (command === "doctor") {
    if (args.length > 1) throw new Error("Usage: devatlas doctor [path]");
    const ok = await runDoctor(args[0] ?? ".", config.home, hasSarvamKey());
    if (!ok) process.exitCode = 1;
    return;
  }

  if (command === "status") {
    if (args.length > 1) throw new Error("Usage: devatlas status [path]");
    const projectDir = await canonicalProjectDir(args[0] ?? ".");
    const status = await inspectProjectStatus(projectDir, config.home);
    console.log(terminalText(formatStatus(status)));
    return;
  }

  if (command === "serve") {
    const { runServe } = await import("./serve");
    await runServe(args, process.env, config);
    return;
  }

  if (command === "chat") {
    if (args.length > 1) throw new Error("Usage: devatlas chat [path]");
    await runInteractiveChat(args[0] ?? ".");
    return;
  }

  const { values, positionals } = parseArgs({
    args,
    options: command === "analyze" ? { enrich: { type: "boolean" } as const } : {},
    allowPositionals: true,
  });
  if (positionals.length > 1) throw new Error(`Usage: devatlas ${command} [path]`);
  const target = positionals[0] ?? ".";

  if ((command === "enrich" || values.enrich) && !hasSarvamKey()) {
    throw new Error("Set SARVAM_API_KEY or sarvamApiKey in devatlas config before enriching.");
  }

  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once("SIGINT", abort);
  process.once("SIGTERM", abort);

  try {
    if (command === "enrich") {
      console.error(`Enriching saved graph (${terminalText(target)})…`);
      const { enrichment } = await enrichSavedProject({
        target,
        home: config.home,
        signal: controller.signal,
        onProgress(done, total, analyzed) {
          if (done === total || done % 25 === 0) {
            console.error(`Sarvam processed ${done}/${total} nodes (${analyzed} analyzed).`);
          }
        },
      });
      console.log(`Enriched ${enrichment.analyzed}/${enrichment.total} nodes.${enrichment.reason ? ` (${terminalText(enrichment.reason)})` : ""}`);
      return;
    }

    console.error(`Analyzing ${terminalText(target)}…`);
    const result = await analyzeRepository({
      target,
      home: config.home,
      enrich: values.enrich === true,
      signal: controller.signal,
      onEnrichmentProgress(done, total, analyzed) {
        if (done === total || done % 25 === 0) {
          console.error(`Sarvam processed ${done}/${total} nodes (${analyzed} analyzed).`);
        }
      },
    });
    console.log(
      `Saved static graph to ${terminalText(result.projectDir)}/.devatlas (${result.graph.nodes.length} nodes, ${result.graph.edges.length} edges · ${result.summary.functions} functions, ${result.summary.endpoints} routes).`,
    );
    if (result.embeddingsStatus === "saved" && result.graph.embeddings) {
      console.log(`Saved ${Object.keys(result.graph.embeddings.vectors).length} embeddings (${result.graph.embeddings.dims}d).`);
    } else {
      console.error("Embeddings step skipped or failed; static graph remains saved and usable.");
    }
    if (result.enrichment) {
      console.log(
        `Enrichment: ${result.enrichment.analyzed}/${result.enrichment.total} nodes${result.enrichment.reason ? ` (${terminalText(result.enrichment.reason)})` : ""}.`,
      );
    }
    for (const notice of result.graph.truncations ?? []) console.log(terminalText(notice.detail));
  } finally {
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
  }
}

main().catch((error) => {
  if (error instanceof Error && error.name === "AbortError") {
    process.exitCode = 130;
    return;
  }
  console.error(terminalText(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
