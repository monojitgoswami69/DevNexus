import { compactGraph } from '@/devatlas-worker/src/compact-graph';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { ensureAccount } from '@/lib/accounts';
import { rateLimit } from '@/lib/rateLimit';
import { readIndexGraph, IndexGraphError } from '@/lib/readIndexGraph';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const account = await ensureAccount(session);
    if (!rateLimit(`graph-read:${account.id}`, 60, 60_000).allowed) {
      return NextResponse.json({ error: 'Too many graph reads — slow down.' }, { status: 429 });
    }
    return NextResponse.json(compactGraph(await readIndexGraph(account.id, (await params).id)));
  } catch (error) {
    if (error instanceof IndexGraphError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Failed to fetch graph' }, { status: 500 });
  }
}
