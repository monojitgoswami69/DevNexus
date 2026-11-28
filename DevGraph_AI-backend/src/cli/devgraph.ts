#!/usr/bin/env node
/**
 * DevGraph CLI.
 *
 *   devgraph serve [--port=N] [--no-open] [--dev]     isolated local instance
 *   devgraph analyze <path|url> [--json] [--out=f] [--full]
 *   devgraph config                                   print machine config
 *   devgraph help
 */

import "../env-load";
import { ensureDefaultConfig, loadConfig } from "./config";
import { runAnalyze } from "./analyze-cmd";
import { runServe } from "./serve";

async function main(): Promise<void> {
  const [, , command, ...rest] = process.argv;

  switch (command) {
    case "serve":
      await runServe(rest);
      return;

    case "analyze": {
      const target = rest.find((a) => !a.startsWith("--"));
      if (!target) {
        console.error("usage: devgraph analyze <path|url> [--json] [--out=graph.json] [--full]");
        process.exitCode = 1;
        return;
      }
      const projectsRoot = loadConfig().projectsRoot;
      const expanded = target.startsWith("/") || /^https?:\/\//i.test(target) || target.startsWith("~")
        ? target
        : `${projectsRoot.replace(/\/+$/, "")}/${target}`;
      await runAnalyze(expanded, rest);
      return;
    }

    case "config": {
      const path = ensureDefaultConfig();
      console.log(`DevGraph CLI config: ${path}`);
      console.log(JSON.stringify(loadConfig(), null, 2));
      return;
    }

    case "version":
      console.log("DevGraph CLI v1.0.0");
      return;

    case "help":
    case undefined:
      console.log(`DevGraph CLI

  devgraph serve [--port=N] [--no-open] [--dev]
      Start the web UI and its analyzer child on two loopback ports.
      No sign-in required; local index storage defaults to ~/.devgraph/.

  devgraph analyze <path|url> [--json] [--out=graph.json] [--full]
      Analyze a local directory (or GitHub repo) and print the graph summary.
      --full waits for history and optional AI enrichment; --out writes graph JSON.

  devgraph config
      Print the machine-level config (~/.devgraph/config.json).

  devgraph help | version`);
      return;

    default:
      console.error(`Unknown command '${command}'. Try 'devgraph help'.`);
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
