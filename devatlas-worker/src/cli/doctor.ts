import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, open, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { EMBEDDING_MODEL } from "../../../shared/graph-search";
import { canonicalProjectDir, storageDirFor } from "./storage";

const exec = promisify(execFile);

interface DoctorCheck {
  label: string;
  required: boolean;
  ok: boolean;
  detail: string;
}

async function checkDirWritable(dir: string): Promise<boolean> {
  try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
    const probe = join(dir, `.devatlas-doctor-${process.pid}-${Date.now()}`);
    const handle = await open(probe, "w", 0o600);
    await handle.close();
    await rm(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

export async function runDoctor(target: string, configHome: string, sarvamConfigured: boolean): Promise<boolean> {
  const projectDir = await canonicalProjectDir(target);
  const checks: DoctorCheck[] = [];

  const nodeMajor = Number(process.versions.node.split(".")[0] ?? 0);
  checks.push({
    label: "Node.js runtime",
    required: true,
    ok: nodeMajor >= 22,
    detail: `v${process.versions.node}${nodeMajor >= 22 ? "" : " (requires >= 22)"}`,
  });

  try {
    const { stdout } = await exec("git", ["--version"], { timeout: 5_000 });
    checks.push({ label: "Git CLI", required: true, ok: true, detail: stdout.trim() });
  } catch {
    checks.push({ label: "Git CLI", required: true, ok: false, detail: "not found on PATH" });
  }

  let storageDetail: string;
  let storageOk = false;
  try {
    const projectStat = await stat(projectDir);
    if (!projectStat.isDirectory()) {
      storageDetail = `${projectDir} is not a directory`;
    } else {
      storageOk = await checkDirWritable(storageDirFor(projectDir));
      storageDetail = storageOk ? `${storageDirFor(projectDir)} writable` : `${storageDirFor(projectDir)} is not writable`;
    }
  } catch (error) {
    storageDetail = (error as NodeJS.ErrnoException).code === "ENOENT"
      ? `${projectDir} does not exist`
      : `Unable to inspect project directory ${projectDir}`;
  }
  checks.push({
    label: "Project storage",
    required: true,
    ok: storageOk,
    detail: storageDetail,
  });

  const configOk = await checkDirWritable(configHome);
  checks.push({
    label: "User config directory",
    required: true,
    ok: configOk,
    detail: configOk ? `${configHome} writable` : `${configHome} is not writable`,
  });

  let transformersAvailable = false;
  try {
    await import("@huggingface/transformers");
    transformersAvailable = true;
  } catch {
    transformersAvailable = false;
  }
  checks.push({
    label: "Embedding runtime",
    required: false,
    ok: transformersAvailable && process.env.DEVATLAS_EMBEDDINGS !== "0",
    detail: process.env.DEVATLAS_EMBEDDINGS === "0"
      ? "disabled via DEVATLAS_EMBEDDINGS=0 (falls back to BM25 graph search)"
      : transformersAvailable
        ? `${EMBEDDING_MODEL} package ready (optional; BM25 fallback if offline)`
        : "@huggingface/transformers unavailable (falls back to BM25 graph search)",
  });

  checks.push({
    label: "Sarvam AI key",
    required: false,
    ok: sarvamConfigured,
    detail: sarvamConfigured
      ? "configured (no live request sent)"
      : "not configured (optional; local graph chat works without a key)",
  });

  console.log("DevAtlas Doctor\n");
  console.log("Required:");
  for (const c of checks.filter((item) => item.required)) {
    console.log(`  ${c.ok ? "✓" : "✗"} ${c.label}: ${c.detail}`);
  }
  console.log("\nOptional:");
  for (const c of checks.filter((item) => !item.required)) {
    console.log(`  ${c.ok ? "✓" : "○"} ${c.label}: ${c.detail}`);
  }

  return checks.filter((item) => item.required).every((item) => item.ok);
}
