import { compactGraph } from '@/shared/compact-graph';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { ensureAccount } from '@/lib/accounts';
import { rateLimit } from '@/lib/rateLimit';
import { readIndexGraphSnapshot, IndexGraphError } from '@/lib/readIndexGraph';
import { repo } from '@/lib/repo';
import { INDEX_GRAPH_STATUS_HEADER } from '@/lib/pipelineStatus';

const graphHeaders = (status: string | null) => ({
  'Cache-Control': 'private, no-store',
  [INDEX_GRAPH_STATUS_HEADER]: status ?? '',
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const account = await ensureAccount(session);
    if (!rateLimit(`graph-read:${account.id}`, 60, 60_000).allowed) {
      return NextResponse.json({ error: 'Too many graph reads — slow down.' }, { status: 429 });
    }
    const { graph, status } = await readIndexGraphSnapshot(account.id, (await params).id);
    return NextResponse.json(compactGraph(graph), { headers: graphHeaders(status) });
  } catch (error) {
    if (error instanceof IndexGraphError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Failed to fetch graph' }, { status: 500 });
  }
}

export async function HEAD(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user) return new Response(null, { status: 401 });
  try {
    const account = await ensureAccount(session);
    if (!rateLimit(`graph-status:${account.id}`, 60, 60_000).allowed) {
      return new Response(null, { status: 429 });
    }
    const { id } = await params;
    const index = await repo.getIndexSummary(id);
    if (!index || (index.userId !== account.id && !(await repo.hasSharedAccess(account.id, id)))) {
      return new Response(null, { status: 404 });
    }
    return new Response(null, { headers: graphHeaders(index.status) });
  } catch {
    return new Response(null, { status: 500 });
  }
}
