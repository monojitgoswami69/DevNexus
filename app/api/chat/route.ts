import { NextResponse } from 'next/server';
import { processQuery } from '@/lib/chatEngine';
import { ensureAccount } from '@/lib/accounts';
import { readIndexGraph, IndexGraphError } from '@/lib/readIndexGraph';
import { getSession } from '@/lib/session';
import { readChatRequest, RequestError } from '@/lib/chatRequest';
import { anonymousKey, rateLimit } from '@/lib/rateLimit';

export async function POST(request: Request) {
  try {
    const session = await getSession();
    // Authenticated users: 20 messages/min. Anonymous demo chat: 10/min per IP
    // (demo answers are deterministic and cost no model quota, but the
    // endpoint still validates and traverses a graph per call).
    const limit = session?.user
      ? rateLimit(`chat:${String(session.user.id)}`, 20, 60_000)
      : rateLimit(anonymousKey(request, 'chat-anon'), 10, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'Too many messages — slow down.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
      );
    }

    const { query, history, graph, localOnly } = await readChatRequest(request, Boolean(session?.user), async id => {
      if (!session?.user) throw new RequestError('Sign in to chat with an indexed graph', 401);
      return readIndexGraph((await ensureAccount(session)).id, id);
    });
    const result = await processQuery(query, history, graph, { localOnly, signal: request.signal });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof RequestError || error instanceof IndexGraphError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Chat request failed' }, { status: 500 });
  }
}
