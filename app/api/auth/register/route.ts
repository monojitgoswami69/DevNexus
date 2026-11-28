import { NextResponse } from 'next/server';
import { isLocalMode } from '@/lib/mode';
import { readJsonObject } from '@/lib/jsonBody';
import { readPasswordCredentials, registerPasswordAccount } from '@/lib/passwordAuth';
import { anonymousKey, rateLimit } from '@/lib/rateLimit';

export async function POST(request: Request) {
  if (isLocalMode()) return NextResponse.json({ error: 'Registration is unavailable in CLI mode.' }, { status: 404 });
  const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') return NextResponse.json({ error: 'Expected JSON credentials.' }, { status: 415 });
  if (!rateLimit(anonymousKey(request, 'password-registration'), 8, 10 * 60_000).allowed) {
    return NextResponse.json({ error: 'Too many registration attempts. Try again later.' }, { status: 429 });
  }
  const body = await readJsonObject(request);
  const input = readPasswordCredentials(body?.email, body?.password);
  if (!input) {
    return NextResponse.json({ error: 'Enter a valid email and a password of at least 12 characters.' }, { status: 400 });
  }

  try {
    const account = await registerPasswordAccount(input.email, input.password);
    if (!account) return NextResponse.json({ error: 'Unable to create an account with these credentials.' }, { status: 409 });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Unable to create an account right now.' }, { status: 503 });
  }
}
