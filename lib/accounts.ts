import { repo } from '@/lib/repo';
import { isLocalMode, localSessionUser } from '@/lib/mode';
import { demoIndexValues } from '@/lib/demo';

import { isRecord } from './wire';

type Account = Awaited<ReturnType<typeof repo.upsertUserByGithubId>>;

function isUniqueViolation(error: unknown): boolean {
  const cause = isRecord(error) ? error.cause : undefined;
  const code = isRecord(cause) ? cause.code : isRecord(error) ? error.code : undefined;
  if (code === '23505') return true;
  return /duplicate key|unique constraint/i.test(String(error));
}

/** Provisions (or refreshes) the per-user read-only demo index. */
async function withDemoIndex(account: Account) {
  const demo = demoIndexValues(account.id);
  const owned = await repo.listIndexesForUser(account.id, []);
  const existingDemo = owned.find((idx) => idx.id === demo.id || idx.repoName === demo.repoName);
  if (existingDemo) {
    if (existingDemo.repoName === demo.repoName && existingDemo.repoUrl === demo.repoUrl &&
        existingDemo.visibility === demo.visibility && existingDemo.status === demo.status &&
        existingDemo.progress === demo.progress && existingDemo.nodesCount === demo.nodesCount &&
        existingDemo.shareCode === demo.shareCode) return account;
    await repo.updateIndex(existingDemo.id, {
      repoName: demo.repoName,
      repoUrl: demo.repoUrl,
      visibility: demo.visibility,
      status: demo.status,
      progress: demo.progress,
      nodesCount: demo.nodesCount,
      shareCode: demo.shareCode,
      updatedAt: new Date(),
    });
  } else {
    try {
      await repo.createIndexRow({
        userId: account.id,
        repoName: demo.repoName,
        repoUrl: demo.repoUrl,
        visibility: demo.visibility,
        status: demo.status,
        progress: demo.progress,
        nodesCount: demo.nodesCount,
        shareCode: demo.shareCode,
      });
    } catch (error) {
      const concurrentDemo = isUniqueViolation(error) && await repo.findIndexByShareCode(demo.shareCode);
      if (!concurrentDemo || concurrentDemo.userId !== account.id) throw error;
    }
  }
  return account;
}

/**
 * Resolves the signed-in identity to a database user.
 *
 * Local mode (`devgraph serve`): returns the single synthetic local user —
 * no GitHub identity, no token, no external calls.
 * Cloud mode: one indexed SELECT on the API-route happy path; the sign-in
 * callback passes `accessToken`, which triggers the full upsert + demo
 * provisioning.
 */
export async function ensureAccount(
  session: { user?: unknown },
  options?: { accessToken?: string | null; provisionDemo?: boolean },
): Promise<Account> {
  if (isLocalMode()) {
    const local = localSessionUser();
    const account = await repo.upsertUserByGithubId({
      githubId: local.githubId,
      username: local.username,
      name: local.name,
      email: local.email,
      avatarUrl: local.image,
    });
    return await withDemoIndex(account);
  }

  const user = session.user;
  if (isRecord(user) && typeof user.passwordAccountId === 'string') {
    const account = await repo.getUserById(user.passwordAccountId);
    if (!account || account.githubId !== null) throw new Error('Account not found');
    return options?.provisionDemo ? await withDemoIndex(account) : account;
  }
  if (!isRecord(user) || typeof user.githubId !== 'number' || !Number.isSafeInteger(user.githubId) || !user.githubId ||
      typeof user.username !== 'string' || !user.username) {
    throw new Error('GitHub identity required');
  }

  const base = {
    githubId: user.githubId,
    username: user.username,
    name: typeof user.name === 'string' ? user.name : null,
    email: typeof user.email === 'string' ? user.email : null,
    avatarUrl: typeof user.image === 'string' ? user.image : null,
  };
  // Only the sign-in path carries a fresh token; a null/empty one must never
  // wipe a previously stored token.
  const tokenUpdate = options?.accessToken ? { githubToken: options.accessToken } : {};

  let account = await repo.upsertUserByGithubId({ ...base, ...tokenUpdate });
  if (!account) throw new Error('Account provisioning failed');

  if (!options?.accessToken) return account;

  // A stale row from the pre-githubId era can hold the same username. Rather
  // than failing the whole sign-in, deterministically disambiguate once.
  try {
    return await withDemoIndex(account);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const suffixed = `${user.username}-${user.githubId}`.slice(0, 100);
    account = await repo.upsertUserByGithubId({ ...base, ...tokenUpdate, username: suffixed });
    if (!account) throw new Error('Account provisioning failed');
    return await withDemoIndex(account);
  }
}
