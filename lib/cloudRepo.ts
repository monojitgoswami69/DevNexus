/**
 * Cloud repository — Drizzle + Neon Postgres. Semantics mirror the queries
 * that previously lived inline in the API routes, so the cloud behaviour is
 * unchanged; only the indirection is new.
 */

import { and, eq, getTableColumns, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { indexes, sharedAccess, users } from "@/lib/schema";
import type { IndexCreateValues, IndexPatch, IndexRow, IndexSummary, Repo, UserRow } from "@/lib/repo";

const userColumns = {
  id: users.id, githubId: users.githubId, username: users.username, name: users.name,
  email: users.email, avatarUrl: users.avatarUrl, githubToken: users.githubToken,
};

const { graphData, ...indexColumns } = getTableColumns(indexes);
const indexSummaryColumns = { ...indexColumns, hasGraph: sql<boolean>`${graphData} is not null` };

type DrizzleIndexRow = typeof indexes.$inferSelect;

function toRow(row: DrizzleIndexRow): IndexRow {
  return { ...row };
}

export const cloudRepo: Repo = {
  async upsertUserByGithubId(input): Promise<UserRow> {
    const [account] = await db.insert(users).values({
      githubId: input.githubId,
      username: input.username,
      name: input.name,
      email: input.email,
      avatarUrl: input.avatarUrl,
      ...(input.githubToken ? { githubToken: input.githubToken } : {}),
    }).onConflictDoUpdate({
      target: users.githubId,
      set: {
        username: input.username,
        name: input.name,
        email: input.email,
        avatarUrl: input.avatarUrl,
        ...(input.githubToken ? { githubToken: input.githubToken } : {}),
        updatedAt: new Date(),
      },
    }).returning();
    if (!account) throw new Error("Account provisioning failed");
    const { id, githubId, username, name, email, avatarUrl, githubToken } = account;
    return { id, githubId, username, name, email, avatarUrl, githubToken };
  },

  async getUserById(id: string): Promise<UserRow | null> {
    const [row] = await db.select(userColumns).from(users).where(eq(users.id, id)).limit(1);
    return row ?? null;
  },

  async listSharedIndexIds(userId: string): Promise<string[]> {
    const rows = await db.select({ indexId: sharedAccess.indexId })
      .from(sharedAccess)
      .where(eq(sharedAccess.userId, userId));
    return rows.map((r) => r.indexId);
  },

  async hasSharedAccess(userId: string, indexId: string): Promise<boolean> {
    const rows = await db.select({ id: sharedAccess.id }).from(sharedAccess)
      .where(and(eq(sharedAccess.userId, userId), eq(sharedAccess.indexId, indexId)))
      .limit(1);
    return rows.length > 0;
  },

  async addSharedAccess(userId: string, indexId: string): Promise<void> {
    await db.insert(sharedAccess).values({ userId, indexId });
  },

  async listIndexesForUser(userId: string, sharedIndexIds: string[]): Promise<IndexSummary[]> {
    const owned = eq(indexes.userId, userId);
    const filter = sharedIndexIds.length ? or(owned, inArray(indexes.id, sharedIndexIds)) : owned;
    return await db.select(indexSummaryColumns).from(indexes).where(filter);
  },

  async getIndexSummary(id: string): Promise<IndexSummary | null> {
    const [row] = await db.select(indexSummaryColumns).from(indexes).where(eq(indexes.id, id)).limit(1);
    return row ?? null;
  },

  async createIndexRow(values: IndexCreateValues): Promise<IndexRow> {
    const [row] = await db.insert(indexes).values(values).returning();
    if (!row) throw new Error("Index creation failed");
    return toRow(row);
  },

  async getIndexById(id: string): Promise<IndexRow | null> {
    const [row] = await db.select().from(indexes).where(eq(indexes.id, id)).limit(1);
    return row ? toRow(row) : null;
  },

  async findIndexByShareCode(code: string): Promise<IndexRow | null> {
    const [row] = await db.select().from(indexes).where(eq(indexes.shareCode, code)).limit(1);
    return row ? toRow(row) : null;
  },

  async updateIndex(id: string, patch: IndexPatch): Promise<void> {
    await db.update(indexes).set(patch).where(eq(indexes.id, id));
  },

  async updateIndexForRun(id: string, runId: string | null, revision: number | null, patch: IndexPatch): Promise<boolean> {
    const matchesRun = runId === null ? isNull(indexes.analysisRunId) : eq(indexes.analysisRunId, runId);
    const statement = db.update(indexes).set(revision === null ? patch : { ...patch, analysisRevision: revision })
      .where(and(eq(indexes.id, id), matchesRun, revision === null ? undefined : lt(indexes.analysisRevision, revision)));
    const updated = await statement;
    return Number('rowCount' in updated ? updated.rowCount : updated.count) > 0;
  },

  async deleteIndexById(id: string): Promise<void> {
    await db.delete(indexes).where(eq(indexes.id, id));
  },
};
