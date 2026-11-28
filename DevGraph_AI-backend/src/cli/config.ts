/**
 * Machine-level configuration for the DevGraph CLI: ~/.devgraph/config.json.
 * Created with defaults on first use; every field is optional and
 * CLI flags override it.
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";

export interface DevGraphConfig {
  /** Port the local instance listens on. */
  port?: number;
  /** Open the browser automatically after `devgraph serve`. */
  openBrowser?: boolean;
  /** Default root for relative paths passed to `devgraph analyze`. */
  projectsRoot?: string;
}

const DEFAULTS: Required<DevGraphConfig> = {
  port: 4321,
  openBrowser: true,
  projectsRoot: "~/projects",
};

export function configDir(): string {
  return join(homedir(), ".devgraph");
}

export function configFilePath(): string {
  return join(configDir(), "config.json");
}

export function loadConfig(): Required<DevGraphConfig> {
  const path = configFilePath();
  let user: DevGraphConfig = {};
  try {
    if (existsSync(path)) {
      const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
      if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a config object');
      if ('port' in value) {
        if (typeof value.port !== 'number' || !Number.isInteger(value.port) || value.port < 1 || value.port > 65535) throw new Error('Invalid port');
        user.port = value.port;
      }
      if ('projectsRoot' in value) {
        if (typeof value.projectsRoot !== 'string' || !value.projectsRoot.trim()) throw new Error('Invalid projectsRoot');
        user.projectsRoot = value.projectsRoot;
      }
      if ('openBrowser' in value) {
        if (typeof value.openBrowser !== 'boolean') throw new Error('Invalid openBrowser');
        user.openBrowser = value.openBrowser;
      }
    }
  } catch {
    console.error(`CLI_CONFIG_UNAVAILABLE: could not load ${path} — using defaults.`);
    return { ...DEFAULTS };
  }
  return { ...DEFAULTS, ...user };
}

export function ensureDefaultConfig(): string {
  const path = configFilePath();
  if (!existsSync(path)) {
    mkdirSync(configDir(), { recursive: true });
    writeFileSync(path, JSON.stringify(DEFAULTS, null, 2));
  }
  return path;
}
