import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { repo } from '@/lib/repo';
import { randomInt } from 'node:crypto';
import { ensureAccount } from '@/lib/accounts';
import { DEMO_REPO_NAME } from '@/lib/demo';
import { parseRepoInput } from '@/lib/repoUrl';
import { rateLimit } from '@/lib/rateLimit';
import { readJsonObject } from '@/lib/jsonBody';

// Helper to generate 6-char share code excluding ambiguous chars (0, O, 1, I, l)
function generateShareCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(randomInt(chars.length));
  }
  return code;
}

// Helper to get or create the DB user from session
async function getOrCreateUser(session: Record<string, unknown>) {
  return ensureAccount(session as { user?: unknown });
}

// GET — Fetch all indexes for the authenticated user (owned + shared).
export async function GET() {
  const session = await getSession();

  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const dbUser = await getOrCreateUser(session as unknown as Record<string, unknown>);

    const sharedIndexIds = await repo.listSharedIndexIds(dbUser.id);
    const allIndexes = await repo.listIndexesForUser(dbUser.id, sharedIndexIds);

    // Map to the shape the frontend expects
    const result = allIndexes.map(idx => ({
      id: idx.id,
      name: idx.repoName,
      url: idx.repoUrl,
      lastIndexed: idx.lastIndexed ? timeAgo(idx.lastIndexed) : 'Never',
      nodesCount: idx.nodesCount || 'Calculating...',
      visibility: idx.visibility as 'Public' | 'Private',
      status: idx.status as 'Ready' | 'Queued' | 'Parsing' | 'Analyzing' | 'Failed',
      progress: idx.progress || 0,
      errorMessage: idx.errorMessage || undefined,
      isDemoRepo: idx.repoName === DEMO_REPO_NAME,
      shareCode: idx.userId === dbUser.id ? idx.shareCode : '',
      isOwner: idx.userId === dbUser.id,
      ...(idx.userId === dbUser.id && idx.analysisJobId && ['Queued', 'Parsing', 'Analyzing'].includes(idx.status)
        ? { jobId: idx.analysisJobId } : {}),
      ...(idx.hasGraph ? { hasGraph: true } : {}),
    }));

    return NextResponse.json(result);
  } catch (error) {
    console.error('Indexes fetch error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch indexes' },
      { status: 500 }
    );
  }
}

// POST — Create a new index
export async function POST(request: Request) {
  const session = await getSession();

  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    if (!rateLimit(`index-create:${String(session.user.id)}`, 10, 10 * 60_000).allowed) {
      return NextResponse.json({ error: 'Too many indexes created. Try again later.' }, { status: 429 });
    }

    const body = await readJsonObject(request);
    if (!body) return NextResponse.json({ error: 'Expected a JSON object.' }, { status: 400 });
    const { repoName, repoUrl } = body;

    if (!repoName || !repoUrl) {
      return NextResponse.json({ error: 'repoName and repoUrl are required' }, { status: 400 });
    }
    if (typeof repoName !== 'string' || repoName.length > 200 || typeof repoUrl !== 'string' || repoUrl.length > 1024) {
      return NextResponse.json({ error: 'repoName and repoUrl length limits exceeded' }, { status: 400 });
    }
    // Validate at creation time — previously any string was accepted and the
    // failure only surfaced later, at analysis dispatch. GitHub URLs and
    // absolute local paths (native analysis) are both valid inputs.
    const repoInput = parseRepoInput(repoUrl);
    if (!repoInput) {
      return NextResponse.json(
        { error: 'repoUrl must be a GitHub repository URL like https://github.com/owner/repo, or an absolute local directory path' },
        { status: 400 },
      );
    }

    const dbUser = await getOrCreateUser(session as unknown as Record<string, unknown>);
    const shareCode = generateShareCode();

    const idx = await repo.createIndexRow({
      userId: dbUser.id,
      repoName,
      repoUrl,
      visibility: 'Private',
      status: 'Queued',
      progress: 15,
      nodesCount: 'Calculating...',
      shareCode,
    });

    return NextResponse.json({
      id: idx.id,
      name: idx.repoName,
      url: idx.repoUrl,
      lastIndexed: 'Just now',
      nodesCount: idx.nodesCount || 'Calculating...',
      visibility: idx.visibility as 'Public' | 'Private',
      status: idx.status as 'Ready' | 'Queued' | 'Parsing' | 'Analyzing' | 'Failed',
      progress: idx.progress || 0,
      errorMessage: undefined,
      isDemoRepo: false,
      shareCode: idx.shareCode,
      isOwner: true,
    });
  } catch (error) {
    console.error('Index create error:', error);
    return NextResponse.json(
      { error: 'Failed to create index' },
      { status: 500 }
    );
  }
}

// Helper: relative time ago
function timeAgo(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min${minutes > 1 ? 's' : ''} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days > 1 ? 's' : ''} ago`;
}
