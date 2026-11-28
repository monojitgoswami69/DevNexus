import { NextResponse } from 'next/server';
import { isLocalMode } from '@/lib/mode';

/**
 * Tells the UI which runtime it is in. Local instances (`devgraph serve`)
 * auto-authenticate a synthetic local user and hide the sign-in flow; the
 * cloud deployment keeps GitHub OAuth.
 */
export async function GET() {
  const local = isLocalMode();
  return NextResponse.json({
    local,
    github: !local && Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
  });
}
