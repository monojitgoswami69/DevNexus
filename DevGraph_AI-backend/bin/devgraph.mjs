#!/usr/bin/env node
/**
 * `devgraph` bin shim — registers tsx's ESM loader so the TypeScript CLI
 * entrypoint can run straight from a checkout (npm link / npx).
 */
import { register } from "tsx/esm/api";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const here = fileURLToPath(new URL("..", import.meta.url));
register({ tsconfig: resolve(here, "tsconfig.json") });
await import(pathToFileURL(resolve(here, "src/cli/devgraph.ts")).href);
