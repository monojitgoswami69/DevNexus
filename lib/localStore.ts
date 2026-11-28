import type { IndexSummary } from "./repo";
/**
 * File-backed repository for local mode (`devgraph serve`).
 *
 * Everything lives in a single JSON document under the local data directory
 * (~/.devgraph/ by default). Route bundles share state within the Next.js
 * process. The DevAtlas launcher commits mutations atomically before returning.
 */

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "fs";
import { localDataDir, LOCAL_USER_ID } from "@/lib/mode";
import type { IndexCreateValues, IndexPatch, IndexRow, Repo, UserRow } from "@/lib/repo";
import { isRecord } from './wire';

interface StoreShape {
  version: 1;
  users: Array<{ id: string; githubId: number; username: string; name: string | null; avatarUrl: string | null; email: string | null; githubToken: string | null }>;
  indexes: Array<Record<string, unknown>>;
  sharedAccess: Array<{ userId: string; indexId: string }>;
}

const EMPTY: StoreShape = { version: 1, users: [], indexes: [], sharedAccess: [] };

class StoreFormatError extends Error {
  readonly code = 'LOCAL_STORE_INVALID_FORMAT';
}

function isUser(value: unknown): value is UserRow {
  return isRecord(value) && typeof value.id === 'string' && typeof value.username === 'string' &&
    typeof value.githubId === 'number' && ['name', 'avatarUrl', 'email', 'githubToken'].every(k => value[k] === null || typeof value[k] === 'string');
}

function isStoreShape(value: unknown): value is StoreShape {
  return isRecord(value) && value.version === 1 && Array.isArray(value.users) && value.users.every(isUser) &&
    Array.isArray(value.indexes) && value.indexes.every((row: unknown) => isRecord(row) &&
      ['id', 'userId', 'repoName', 'repoUrl', 'visibility', 'status', 'shareCode', 'createdAt', 'updatedAt'].every(k => typeof row[k] === 'string') &&
      ['lastIndexed', 'nodesCount', 'errorMessage'].every(k => row[k] == null || typeof row[k] === 'string') &&
      (row.progress == null || typeof row.progress === 'number')) &&
    Array.isArray(value.sharedAccess) && value.sharedAccess.every((row: unknown) => isRecord(row) && typeof row.userId === 'string' && typeof row.indexId === 'string');
}

interface StoreState {
  data: StoreShape | null;
  timer: ReturnType<typeof setTimeout> | undefined;
}

// Next.js dev can compile separate copies for different routes.
const processGlobal = globalThis as typeof globalThis & { devAtlasLocalStores?: Map<string, StoreState> };
const stores = processGlobal.devAtlasLocalStores ??= new Map();

function stateFor(file: string): StoreState {
  let state = stores.get(file);
  if (!state) {
    state = { data: null, timer: undefined };
    stores.set(file, state);
  }
  return state;
}

function dataFilePath(): string {
  return `${localDataDir()}/data.json`;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function quarantine(file: string): string {
  // Reserve the name exclusively: POSIX rename would otherwise replace an
  // earlier recovery file if the clock repeated a millisecond.
  for (let stamp = Date.now(); ; stamp++) {
    const backup = `${file}.corrupt-${stamp}`;
    let fd: number;
    try {
      fd = openSync(backup, "wx", 0o600);
    } catch (error) {
      if (hasCode(error, "EEXIST")) continue;
      throw error;
    }
    closeSync(fd);
    renameSync(file, backup);
    return backup;
  }
}

function loadStore(): StoreShape {
  const file = dataFilePath();
  const state = stateFor(file);
  if (state.data) return state.data;
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if (!hasCode(error, "ENOENT")) throw error;
    state.data = structuredClone(EMPTY);
    return state.data;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const backup = quarantine(file);
    console.error(`Invalid local store JSON preserved at ${backup}`);
    // Fail this request. The next load starts fresh through ENOENT, or sees
    // a file restored by the operator. Never log the invalid JSON itself.
    throw new StoreFormatError("Local store contains invalid JSON; the original file was preserved.");
  }
  if (!isStoreShape(parsed)) throw new StoreFormatError('Unsupported local store format; original file left in place.');
  state.data = parsed;
  return state.data;
}

function persist(): void {
  const file = dataFilePath();
  const state = stateFor(file);
  const directory = localDataDir();
  function commit() {
    const temp = `${file}.tmp`;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const fd = openSync(temp, "w", 0o600);
    try {
      writeFileSync(fd, JSON.stringify(state.data, null, 2));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
  }
  if (state.timer) clearTimeout(state.timer);
  if (process.env.DEVATLAS_LOCAL_ORIGIN) {
    try { commit(); }
    catch (error) {
      state.data = null;
      throw error;
    }
  } else {
    state.timer = setTimeout(() => {
      state.timer = undefined;
      try { commit(); }
      catch (error) {
        state.data = null;
        console.error("Local store write failed:", error instanceof Error ? error.message : error);
      }
    }, 120);
  }
}

function reviver(row: Record<string, unknown>): IndexRow {
  const toDate = (v: unknown): Date | null => (typeof v === "string" ? new Date(v) : (v as Date | null) ?? null);
  return {
    ...row,
    lastIndexed: toDate(row.lastIndexed),
    createdAt: toDate(row.createdAt) ?? new Date(),
    updatedAt: toDate(row.updatedAt) ?? new Date(),
  } as IndexRow;
}

function toStorage(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

function randomId(): string {
  return `idx-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

function ensureLocalUser(): UserRow {
  const s = loadStore();
  let user = s.users.find((u) => u.id === LOCAL_USER_ID);
  if (!user) {
    user = {
      id: LOCAL_USER_ID,
      githubId: 0,
      username: "local",
      name: "Local User",
      avatarUrl: null,
      email: null,
      githubToken: null,
    };
    s.users.push(user);
    persist();
  }
  return user;
}

function indexSummary({ graphData, ...summary }: IndexRow): IndexSummary {
  return { ...summary, hasGraph: graphData != null };
}

export const localRepo: Repo = {
  async upsertUserByGithubId(_input): Promise<UserRow> {
    // Local mode has exactly one trusted user; identity fields come from the
    // synthetic session and are idempotent.
    return ensureLocalUser();
  },

  async getUserById(id: string): Promise<UserRow | null> {
    return loadStore().users.find((u) => u.id === id) ?? null;
  },

  async listSharedIndexIds(userId: string): Promise<string[]> {
    return loadStore().sharedAccess.filter((s) => s.userId === userId).map((s) => s.indexId);
  },

  async hasSharedAccess(userId: string, indexId: string): Promise<boolean> {
    return loadStore().sharedAccess.some((s) => s.userId === userId && s.indexId === indexId);
  },

  async addSharedAccess(userId: string, indexId: string): Promise<void> {
    const s = loadStore();
    if (s.sharedAccess.some((x) => x.userId === userId && x.indexId === indexId)) return;
    s.sharedAccess.push({ userId, indexId });
    persist();
  },

  async listIndexesForUser(userId: string, sharedIndexIds: string[]): Promise<IndexSummary[]> {
    const s = loadStore();
    const rows = s.indexes
      .map(reviver)
      .filter((idx) => idx.userId === userId || sharedIndexIds.includes(idx.id));
    // Newest first, mirroring the cloud listing's usefulness.
    return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map(indexSummary);
  },

  async getIndexSummary(id: string): Promise<IndexSummary | null> {
    const row = await this.getIndexById(id);
    return row ? indexSummary(row) : null;
  },

  async createIndexRow(values: IndexCreateValues): Promise<IndexRow> {
    const s = loadStore();
    const now = new Date();
    const row: IndexRow = {
      id: randomId(),
      userId: values.userId,
      repoName: values.repoName,
      repoUrl: values.repoUrl,
      visibility: values.visibility,
      status: values.status,
      progress: values.progress,
      nodesCount: values.nodesCount,
      errorMessage: null,
      graphData: null,
      shareCode: values.shareCode,
      lastIndexed: null,
      createdAt: now,
      updatedAt: now,
    };
    s.indexes.push(toStorage(row as unknown as Record<string, unknown>));
    persist();
    return row;
  },

  async getIndexById(id: string): Promise<IndexRow | null> {
    const row = loadStore().indexes.find((idx) => idx.id === id);
    return row ? reviver(row) : null;
  },

  async findIndexByShareCode(code: string): Promise<IndexRow | null> {
    const row = loadStore().indexes.find((idx) => idx.shareCode === code);
    return row ? reviver(row) : null;
  },

  async updateIndex(id: string, patch: IndexPatch): Promise<void> {
    const s = loadStore();
    const row = s.indexes.find((idx) => idx.id === id);
    if (!row) return;
    Object.assign(row, toStorage(patch as unknown as Record<string, unknown>));
    persist();
  },

  async updateIndexForRun(id: string, runId: string | null, revision: number | null, patch: IndexPatch): Promise<boolean> {
    const row = loadStore().indexes.find((index) => index.id === id);
    if (!row || (row.analysisRunId ?? null) !== runId ||
        (revision !== null && typeof row.analysisRevision === 'number' && row.analysisRevision >= revision)) return false;
    Object.assign(row, toStorage(revision === null ? patch : { ...patch, analysisRevision: revision }));
    persist();
    return true;
  },

  async deleteIndexById(id: string): Promise<void> {
    const s = loadStore();
    s.indexes = s.indexes.filter((idx) => idx.id !== id);
    s.sharedAccess = s.sharedAccess.filter((sa) => sa.indexId !== id);
    persist();
  },
};
