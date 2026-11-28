/**
 * Environment-file loading.
 *
 * This module MUST be the first import in the entrypoint. ESM evaluates every
 * static import before any module-body code runs, so a `config()` call in the
 * entrypoint body executes after services like `gemini-client` have already
 * initialised from `process.env`. Importing this side-effect module first
 * guarantees the dotenv files are loaded before any consumer reads the
 * environment.
 */

import { config } from "dotenv";

// Local development can load the legacy files, while sanitized tests and
// container runners can explicitly disable file-based environment loading.
// This keeps startup behavior predictable without ever printing secret values.
if (process.env.DEVGRAPH_DISABLE_DOTENV !== "1") {
  config({ path: ".env" });
  config({ path: ".myenv" });
}
