import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { repo } from '@/lib/repo';
import { ensureAccount } from '@/lib/accounts';
import { DEMO_REPO_NAME } from '@/lib/demo';
import { readJsonObject } from '@/lib/jsonBody';

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === '23505') return true;
  return /duplicate key|unique constraint/i.test(String(error));
}

// Helper to get DB user from session
async function getDbUser(session: Record<string, unknown>) {
  return ensureAccount(session as { user?: unknown });
}

/**
 * GET — Metadata for a single owned or shared index. The graph snapshot itself
 * is served by the dedicated `GET /api/indexes/[id]/graph` endpoint so this
 * route never drags a multi-megabyte JSONB blob along.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { id } = await params;
    const dbUser = await getDbUser(session as unknown as Record<string, unknown>);
    const index = await repo.getIndexById(id);
    if (!index) return NextResponse.json({ error: 'Index not found' }, { status: 404 });

    if (index.userId !== dbUser.id && !(await repo.hasSharedAccess(dbUser.id, id))) {
      return NextResponse.json({ error: 'Index not found' }, { status: 404 });
    }

    const isOwner = index.userId === dbUser.id;
    return NextResponse.json({
      id: index.id,
      name: index.repoName,
      url: index.repoUrl,
      visibility: index.visibility as 'Public' | 'Private',
      status: index.status,
      progress: index.progress ?? 0,
      nodesCount: index.nodesCount || 'Calculating...',
      errorMessage: index.errorMessage || undefined,
      shareCode: isOwner ? index.shareCode : '',
      isDemoRepo: index.repoName === DEMO_REPO_NAME,
      isOwner,
    });
  } catch (error) {
    console.error('Index fetch error:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Failed to fetch index' }, { status: 500 });
  }
}

// PATCH — Update user-controlled sharing settings only.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();

  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await readJsonObject(request);
    if (!body) return NextResponse.json({ error: 'Expected a JSON object.' }, { status: 400 });
    const dbUser = await getDbUser(session as unknown as Record<string, unknown>);

    if (!dbUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Only allow owner to update
    const existing = await repo.getIndexById(id);
    if (!existing || existing.userId !== dbUser.id) {
      return NextResponse.json({ error: 'Index not found or not owned by you' }, { status: 404 });
    }
    if (existing.repoName === DEMO_REPO_NAME) {
      return NextResponse.json({ error: 'The synthetic demo graph is read-only.' }, { status: 409 });
    }

    // Build update object from user-controlled fields. Pipeline status and
    // graph data are written only by the authenticated analysis proxy or the
    // signed backend callback at /api/indexes/[id]/pipeline.
    const updateData: Record<string, unknown> = {};
    if (body.visibility !== undefined) {
      if (body.visibility !== 'Public' && body.visibility !== 'Private') {
        return NextResponse.json({ error: 'visibility must be Public or Private' }, { status: 400 });
      }
      updateData.visibility = body.visibility;
    }
    if (body.shareCode !== undefined) {
      if (typeof body.shareCode !== 'string' || !/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(body.shareCode)) {
        return NextResponse.json({ error: 'shareCode must be six unambiguous characters' }, { status: 400 });
      }
      // Uniqueness is enforced by the store (unique index in Postgres; a scan
      // in the local store). Surface violations as 409 below.
      void body.shareCode;
      updateData.shareCode = body.shareCode;
    }
    updateData.updatedAt = new Date();

    try {
      await repo.updateIndex(id, updateData);
      const updated = await repo.getIndexById(id);
      return NextResponse.json(updated);
    } catch (error) {
      // Two owners can pass the conflict pre-check simultaneously; the unique
      // constraint is the arbiter — surface it as a 409, not a 500.
      if (isUniqueViolation(error)) {
        return NextResponse.json({ error: 'That share code is already in use' }, { status: 409 });
      }
      throw error;
    }
  } catch (error) {
    console.error('Index update error:', error);
    return NextResponse.json(
      { error: 'Failed to update index' },
      { status: 500 }
    );
  }
}

// DELETE — Delete an index (only if owned by the authenticated user)
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();

  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const dbUser = await getDbUser(session as unknown as Record<string, unknown>);

    if (!dbUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const existing = await repo.getIndexById(id);
    if (!existing || existing.userId !== dbUser.id) {
      return NextResponse.json({ error: 'Index not found or not owned by you' }, { status: 404 });
    }
    if (existing.repoName === DEMO_REPO_NAME) {
      return NextResponse.json({ error: 'The synthetic demo graph is read-only.' }, { status: 409 });
    }

    if (existing.analysisJobId && ['Queued', 'Parsing', 'Analyzing'].includes(existing.status)) {
      const backendUrl = process.env.BACKEND_API_URL || 'http://localhost:3001';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (process.env.BACKEND_API_TOKEN) headers.Authorization = `Bearer ${process.env.BACKEND_API_TOKEN}`;
      await fetch(`${backendUrl}/api/analyze/${encodeURIComponent(existing.analysisJobId)}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ index_id: id, run_id: existing.analysisRunId ?? undefined }),
        redirect: 'error',
        signal: AbortSignal.timeout(3_000),
      }).catch(() => {});
    }

    await repo.deleteIndexById(id);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Index delete error:', error);
    return NextResponse.json(
      { error: 'Failed to delete index' },
      { status: 500 }
    );
  }
}
