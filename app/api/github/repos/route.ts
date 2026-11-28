import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { ensureAccount } from '@/lib/accounts';
import { rateLimit } from '@/lib/rateLimit';
import { isRecord } from '@/lib/wire';

export async function GET() {
  const session = await getSession();

  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!rateLimit(`github-repos:${String((session.user as { githubId?: number }).githubId ?? session.user.email ?? 'unknown')}`, 20, 60_000).allowed) {
    return NextResponse.json({ error: 'Too many requests — slow down.' }, { status: 429 });
  }

  // The OAuth token lives server-side in the users table, never on the
  // browser-visible session object.
  let accessToken: string | null = null;
  try {
    const dbUser = await ensureAccount(session as { user?: unknown });
    accessToken = dbUser.githubToken ?? null;
  } catch {
    return NextResponse.json({ error: 'Unable to resolve the signed-in account.' }, { status: 500 });
  }

  if (!accessToken) {
    return NextResponse.json({ error: 'No GitHub access token stored for this account. Sign in again.' }, { status: 401 });
  }

  try {
    const response = await fetch(
      'https://api.github.com/user/repos?per_page=100&sort=pushed&direction=desc&type=all',
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
        signal: AbortSignal.timeout(20_000),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      return NextResponse.json(
        { error: `GitHub API error: ${response.status}`, details: errorText },
        { status: response.status }
      );
    }

    const repos: unknown = await response.json();
    if (!Array.isArray(repos) || !repos.every((item: unknown) => isRecord(item) &&
      typeof item.full_name === 'string' && typeof item.html_url === 'string' && typeof item.private === 'boolean' &&
      (item.language === null || typeof item.language === 'string') && typeof item.stargazers_count === 'number')) {
      return NextResponse.json({ error: 'Invalid GitHub repository response.' }, { status: 502 });
    }

    // Return a clean, minimal shape
    const cleanRepos = repos.map((repo: Record<string, unknown>) => ({
      name: repo.full_name,
      url: repo.html_url,
      private: repo.private,
      language: repo.language,
      stars: repo.stargazers_count,
    }));

    return NextResponse.json(cleanRepos);
  } catch (error) {
    console.error('GitHub repos fetch error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch GitHub repositories' },
      { status: 500 }
    );
  }
}
