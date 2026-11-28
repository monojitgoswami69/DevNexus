import { useState, useEffect, useRef } from 'react';
import { useSession, signIn } from 'next-auth/react';
import { LOCAL_PROVIDER_ID } from '@/lib/mode';
import { isRecord } from '@/lib/wire';

export function useConsoleIdentity() {
  const { data: session, status: sessionStatus } = useSession();
  const [mounted, setMounted] = useState(false);
  const [showLoader, setShowLoader] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) return;
    const timer = setTimeout(() => {
      setShowLoader(true);
    }, 300);
    return () => clearTimeout(timer);
  }, [mounted]);

  // Local instance detection (`devgraph serve`): auto-authenticate against the
  // built-in local provider — no GitHub, no network, no sign-in flow.
  const [hasGithubSignIn, setHasGithubSignIn] = useState(false);
  const [isLocalInstance, setIsLocalInstance] = useState(false);
  const localSignInRef = useRef(false);
  useEffect(() => {
    fetch('/api/mode')
      .then(async r => { if (!r.ok) throw new Error('Mode request failed'); return r.json(); })
      .then((mode: unknown) => {
        if (!isRecord(mode) || typeof mode.local !== 'boolean') throw new Error('Invalid runtime mode');
        setHasGithubSignIn(mode.github === true);
        if (mode.local) {
          setIsLocalInstance(true);
          if (!localSignInRef.current) {
            localSignInRef.current = true;
            void signIn(LOCAL_PROVIDER_ID, { redirect: false });
          }
        }
      })
      .catch(() => { console.warn('MODE_UNAVAILABLE: unable to detect the local instance'); });
  }, []);

  // Derive auth state from NextAuth session
  const isLoggedIn = sessionStatus === 'authenticated' && !!session;
  const isAuthLoading = sessionStatus === 'loading';

  // Derive user info from session
  const user = {
    name: session?.user?.name || 'User',
    username: `@${String((session?.user as Record<string, unknown>)?.username || session?.user?.name || 'user')}`,
    avatarUrl: session?.user?.image || null,
    avatarInitials: (session?.user?.name || 'U').split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2),
  };
  return { session, mounted, showLoader, isLocalInstance, hasGithubSignIn, isLoggedIn, isAuthLoading, user };
}
