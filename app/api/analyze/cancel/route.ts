import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { repo } from '@/lib/repo';
import { ensureAccount } from '@/lib/accounts';
import { readJsonObject } from '@/lib/jsonBody';
import { errorText, isRecord } from '@/lib/wire';

const BACKEND_URL = process.env.BACKEND_API_URL || 'http://localhost:3001';

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const body = await readJsonObject(request);
  if (!body) {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  if (typeof body.job_id !== 'string' || !body.job_id || body.job_id.length > 200 || body.job_id === '.' || body.job_id === '..' || typeof body.index_id !== 'string' || !body.index_id) {
    return NextResponse.json({ error: 'job_id and index_id are required.' }, { status: 400 });
  }

  try {
    const user = await ensureAccount(session as { user?: unknown });
    const owned = await repo.getIndexSummary(body.index_id);
    if (!owned || owned.userId !== user.id) return NextResponse.json({ error: 'Index not found.' }, { status: 404 });
    if (owned.analysisJobId && owned.analysisJobId !== body.job_id) return NextResponse.json({ error: 'This analysis run has been superseded.' }, { status: 409 });
    if (owned.repoName.startsWith('DEMO GRAPH')) return NextResponse.json({ error: 'The synthetic demo graph is read-only.' }, { status: 409 });

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.BACKEND_API_TOKEN) headers.Authorization = `Bearer ${process.env.BACKEND_API_TOKEN}`;
    const response = await fetch(`${BACKEND_URL}/api/analyze/${encodeURIComponent(body.job_id)}/cancel`, {
      method: "POST",
      headers,
      body: JSON.stringify({ index_id: body.index_id, run_id: owned.analysisRunId ?? undefined }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) return NextResponse.json({ error: errorText(payload, 'Unable to cancel indexing.') }, { status: response.status });
    if (!isRecord(payload) || payload.job_id !== body.job_id || payload.status !== 'cancel_requested') {
      return NextResponse.json({ error: 'Invalid cancellation response.' }, { status: 502 });
    }

    // The worker's terminal update may include the static graph produced before cancellation.
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Cancel indexing error:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Unable to cancel indexing.' }, { status: 503 });
  }
}
