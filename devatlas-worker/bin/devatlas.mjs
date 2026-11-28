#!/usr/bin/env node
import { fileURLToPath } from "node:url";

const tsconfig = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
// Loader initialization can read this setting before register() runs.
process.env.TSX_TSCONFIG_PATH = tsconfig;
const { register: registerCommonJS } = await import("tsx/cjs/api");
const { register: registerESM } = await import("tsx/esm/api");
registerCommonJS({ tsconfig });
registerESM({ tsconfig });
await import(new URL("../src/cli/main.ts", import.meta.url).href);
