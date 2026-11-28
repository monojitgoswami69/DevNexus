import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { repo } from '@/lib/repo';
import { ensureAccount } from '@/lib/accounts';
import { DEMO_REPO_NAME } from '@/lib/demo';
import type { IndexRow } from '@/lib/repo';
import { rateLimit } from '@/lib/rateLimit';
import { readJsonObject } from '@/lib/jsonBody';

// Helper to get DB user from session
async function getDbUser(session: Record<string, unknown>) {
  return ensureAccount(session as { user?: unknown });
}

// POST — Join a shared index via access code
export async function POST(request: Request) {
  const session = await getSession();

  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    if (!rateLimit(`join:${String(session.user.id)}`, 10, 10 * 60_000).allowed) {
      return NextResponse.json({ error: 'Too many access-code attempts. Try again later.' }, { status: 429 });
    }

    const body = await readJsonObject(request);
    if (!body) return NextResponse.json({ error: 'Expected a JSON object.' }, { status: 400 });
    const { accessCode } = body;

    if (!accessCode || typeof accessCode !== 'string') {
      return NextResponse.json({ error: 'Access code is required' }, { status: 400 });
    }

    const cleanCode = accessCode.trim().toUpperCase();

    if (cleanCode.length < 4) {
      return NextResponse.json({ error: 'Access code must be at least 4 characters' }, { status: 400 });
    }

    // Look up the index by share code (codes may point at other users' private indexes)
    const foundIndex = await repo.findIndexByShareCode(cleanCode);

    if (!foundIndex) {
      return NextResponse.json(
        { error: 'Access code does not exist in database' },
        { status: 404 }
      );
    }

    const dbUser = await getDbUser(session as unknown as Record<string, unknown>);

    // Check if user already has access (owns it or already shared)
    if (foundIndex.userId === dbUser.id) {
      return NextResponse.json(
        { error: 'You already own this index', index: formatIndex(foundIndex, true) },
        { status: 409 }
      );
    }

    const existingShare = await repo.hasSharedAccess(dbUser.id, foundIndex.id);
    if (existingShare) {
      return NextResponse.json(
        { error: 'You already have access to this index', index: formatIndex(foundIndex, false) },
        { status: 409 }
      );
    }

    // Create the shared access link
    await repo.addSharedAccess(dbUser.id, foundIndex.id);

    return NextResponse.json({
      success: true,
      index: formatIndex(foundIndex, false),
    });
  } catch (error) {
    console.error('Join index error:', error);
    return NextResponse.json(
      { error: 'Failed to join index' },
      { status: 500 }
    );
  }
}

function formatIndex(idx: IndexRow, isOwner: boolean) {
  return {
    id: idx.id,
    name: idx.repoName,
    url: idx.repoUrl,
    lastIndexed: idx.lastIndexed ? 'Recently' : 'Never',
    nodesCount: idx.nodesCount || 'Calculating...',
    visibility: idx.visibility as 'Public' | 'Private',
    status: idx.status as 'Ready' | 'Queued' | 'Parsing' | 'Analyzing' | 'Failed',
    progress: idx.progress || 0,
    errorMessage: idx.errorMessage || undefined,
    isDemoRepo: idx.repoName === DEMO_REPO_NAME,
    shareCode: idx.shareCode,
    isOwner,
  };
}
