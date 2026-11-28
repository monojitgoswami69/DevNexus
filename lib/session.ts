import { auth } from "@/auth";
import { isLocalMode, localSessionUser } from "@/lib/mode";

/**
 * Session accessor for API routes.
 *
 * Cloud mode: the real NextAuth session (401 flows unchanged).
 * Local mode: a synthetic session — the local instance serves a single
 * trusted user with no sign-in, exactly as the CLI promises.
 */
export async function getSession() {
  if (isLocalMode()) {
    const user = localSessionUser();
    return { user: { ...user } };
  }
  const session = await auth();
  return session?.user ? { user: session.user } : null;
}
