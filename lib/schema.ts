import { pgTable, text, integer, timestamp, unique, jsonb } from 'drizzle-orm/pg-core';

// ─── Users Table ───
export const users = pgTable('users', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  githubId: integer('github_id').unique(),
  username: text('username').notNull().unique(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  email: text('email'),
  loginEmail: text('login_email').unique(),
  passwordHash: text('password_hash'),
  // GitHub OAuth access token, stored server-side only. It is intentionally
  // NOT exposed on the NextAuth session object, so no client JavaScript can
  // read a repo-scoped credential out of the browser.
  githubToken: text('github_token'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ─── Indexes Table ───
export const indexes = pgTable('indexes', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  repoName: text('repo_name').notNull(),
  repoUrl: text('repo_url').notNull(),
  visibility: text('visibility').notNull().default('Private'), // 'Public' | 'Private'
  status: text('status').notNull().default('Queued'), // 'Ready' | 'Queued' | 'Parsing' | 'Analyzing' | 'Failed'
  progress: integer('progress').default(0),
  nodesCount: text('nodes_count'),
  errorMessage: text('error_message'),
  analysisJobId: text('analysis_job_id'),
  analysisRunId: text('analysis_run_id'),
  analysisRevision: integer('analysis_revision').default(0).notNull(),
  // Canonical graph snapshot for reloads, shared access, and cross-device use.
  // The frontend may cache a copy, but it is no longer the source of truth.
  graphData: jsonb('graph_data'),
  shareCode: text('share_code').notNull().unique(),
  lastIndexed: timestamp('last_indexed'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ─── Shared Access Table (junction: user ↔ index via access code) ───
export const sharedAccess = pgTable('shared_access', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  indexId: text('index_id').notNull().references(() => indexes.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  unique('shared_access_user_index_unique').on(table.userId, table.indexId),
]);
