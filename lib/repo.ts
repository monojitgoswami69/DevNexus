/**
 * Storage layer — one interface, two implementations.
 *
 * Cloud (default): Drizzle + Neon Postgres, exactly as before.
 * Local (DEVGRAPH_LOCAL=1, set by `devgraph serve`): a JSON file store under
 * ~/.devgraph/ — no database service, no cloud account, nothing external.
 *
 * Routes call `repo.*` only; they never talk to Drizzle directly, so both
 * modes share identical API semantics.
 */

import { isLocalMode } from "@/lib/mode";

export interface IndexRow {
  id: string;
  userId: string;
  repoName: string;
  repoUrl: string;
  visibility: "Public" | "Private" | string;
  status: string;
  progress: number | null;
  nodesCount: string | null;
  errorMessage: string | null;
  analysisJobId?: string | null;
  analysisRunId?: string | null;
  analysisRevision?: number;
  graphData: unknown;
  shareCode: string;
  lastIndexed: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type IndexSummary = Omit<IndexRow, "graphData"> & { hasGraph: boolean };

export type IndexPatch = Partial<{
  repoName: string;
  repoUrl: string;
  visibility: "Public" | "Private" | string;
  status: string;
  progress: number;
  nodesCount: string;
  errorMessage: string | null;
  analysisJobId?: string | null;
  analysisRunId?: string | null;
  analysisRevision?: number;
  graphData: unknown;
  shareCode: string;
  lastIndexed: Date | null;
  updatedAt: Date;
}>;

export interface UserRow {
  id: string;
  githubId: number | null;
  username: string;
  name: string | null;
  avatarUrl: string | null;
  email: string | null;
  githubToken: string | null;
}

export interface IndexCreateValues {
  userId: string;
  repoName: string;
  repoUrl: string;
  visibility: "Public" | "Private" | string;
  status: string;
  progress: number;
  nodesCount: string;
  shareCode: string;
}

export interface Repo {
  upsertUserByGithubId(user: {
    githubId: number;
    username: string;
    name: string | null;
    email: string | null;
    avatarUrl: string | null;
    githubToken?: string | null;
  }): Promise<UserRow>;
  getUserById(id: string): Promise<UserRow | null>;
  listSharedIndexIds(userId: string): Promise<string[]>;
  hasSharedAccess(userId: string, indexId: string): Promise<boolean>;
  addSharedAccess(userId: string, indexId: string): Promise<void>;
  listIndexesForUser(userId: string, sharedIndexIds: string[]): Promise<IndexSummary[]>;
  getIndexSummary(id: string): Promise<IndexSummary | null>;
  createIndexRow(values: IndexCreateValues): Promise<IndexRow>;
  getIndexById(id: string): Promise<IndexRow | null>;
  findIndexByShareCode(code: string): Promise<IndexRow | null>;
  updateIndex(id: string, patch: IndexPatch): Promise<void>;
  updateIndexForRun(id: string, runId: string | null, revision: number | null, patch: IndexPatch): Promise<boolean>;
  deleteIndexById(id: string): Promise<void>;
}

import { localRepo } from "@/lib/localStore";
import { cloudRepo } from "@/lib/cloudRepo";

export const repo: Repo = isLocalMode() ? localRepo : cloudRepo;
