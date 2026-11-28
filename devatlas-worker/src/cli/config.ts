import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

interface CliConfig {
  home: string;
  path: string;
  port: number;
  openBrowser: boolean;
}

export async function loadConfig(): Promise<CliConfig> {
  const home = resolve(process.env.DEVATLAS_HOME || join(homedir(), ".devatlas"));
  if (process.env.DEVATLAS_HOME && !isAbsolute(process.env.DEVATLAS_HOME)) {
    throw new Error("DEVATLAS_HOME must be an absolute directory.");
  }
  const path = join(home, "config.json");
  const defaults = { home, path, port: 4321, openBrowser: true };
  let content: string;
  try {
    content = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults;
    throw new Error(`Unable to read configuration at ${path}.`);
  }
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error(`Invalid JSON in ${path}.`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`Expected an object in ${path}.`);
  const { port, openBrowser, sarvamApiKey, sarvamModel } = data as Record<string, unknown>;
  if (port !== undefined && (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65534)) {
    throw new Error("The config port must be an integer from 1 to 65534.");
  }
  if (openBrowser !== undefined && typeof openBrowser !== "boolean") {
    throw new Error("The config openBrowser setting must be true or false.");
  }
  if (sarvamApiKey !== undefined && typeof sarvamApiKey !== "string") throw new Error("The config sarvamApiKey must be a string.");
  if (sarvamModel !== undefined && typeof sarvamModel !== "string") throw new Error("The config sarvamModel must be a string.");
  if (!process.env.SARVAM_API_KEY?.trim() && sarvamApiKey?.trim()) {
    process.env.SARVAM_API_KEY = sarvamApiKey.trim();
  }
  if (!process.env.SARVAM_MODEL && sarvamModel?.trim()) process.env.SARVAM_MODEL = sarvamModel.trim();
  return { ...defaults, port: port ?? defaults.port, openBrowser: openBrowser ?? defaults.openBrowser };
}

export async function initConfig({ home, path }: CliConfig): Promise<void> {
  await mkdir(home, { recursive: true, mode: 0o700 });
  try {
    await writeFile(path, `${JSON.stringify({
      port: 4321, openBrowser: true, sarvamApiKey: "", sarvamModel: "",
    }, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
