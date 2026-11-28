import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import GitHub from 'next-auth/providers/github';
import { isLocalMode, localSessionUser, LOCAL_PROVIDER_ID } from '@/lib/mode';
import { PASSWORD_PROVIDER_ID } from '@/lib/authProviders';
import { isRecord } from '@/lib/wire';

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers: isLocalMode()
    ? [
        // Local instance (`devgraph serve`): a zero-friction provider so the
        // UI auto-authenticates without any external identity or network.
        Credentials({
          id: LOCAL_PROVIDER_ID,
          name: 'Local',
          credentials: {},
          authorize: async () => {
            const user = localSessionUser();
            return { id: user.id, name: user.name, email: user.email };
          },
        }),
      ]
    : [
        Credentials({
          id: PASSWORD_PROVIDER_ID,
          name: 'Email',
          credentials: {
            email: { label: 'Email', type: 'email' },
            password: { label: 'Password', type: 'password' },
          },
          authorize: async (credentials, request) => {
            const { authenticatePasswordAccount } = await import('./lib/passwordAuth');
            return await authenticatePasswordAccount(credentials, request);
          },
        }),
        ...(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET ? [GitHub({
          clientId: process.env.GITHUB_CLIENT_ID,
          clientSecret: process.env.GITHUB_CLIENT_SECRET,
          authorization: {
            params: {
              scope: 'read:user user:email repo',
            },
          },
        })] : []),
      ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (isLocalMode()) return true;
      if (account?.provider === PASSWORD_PROVIDER_ID) {
        try {
          const { ensureAccount } = await import('./lib/accounts');
          await ensureAccount({ user: { passwordAccountId: user.id } }, { provisionDemo: true });
          return true;
        } catch {
          return false;
        }
      }
      const github: unknown = profile;
      if (!isRecord(github) || typeof github.id !== 'number' || typeof github.login !== 'string') return false;
      try {
        const { ensureAccount } = await import('./lib/accounts');
        await ensureAccount(
          { user: { ...user, githubId: github.id, username: github.login } },
          // The repo-scoped OAuth token is stored server-side in the users
          // table; it is deliberately NOT exposed on the session object.
          { accessToken: account?.access_token ?? null },
        );
        return true;
      } catch {
        // Do not log the profile, token, connection string, or database error.
        return false;
      }
    },
    async jwt({ token, profile, user, account }) {
      // Persist display identity (username + numeric GitHub ID) for the session.
      // The access token stays out of the JWT/session entirely.
      if (isLocalMode() && user) {
        token.username = localSessionUser().username;
        token.githubId = localSessionUser().githubId;
        return token;
      }
      if (account?.provider === PASSWORD_PROVIDER_ID && user?.id) {
        token.passwordAccountId = user.id;
      }
      if (profile) {
        if (typeof profile.login === 'string') token.username = profile.login;
        if (typeof profile.id === 'number') token.githubId = profile.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        if (typeof token.sub === 'string') session.user.id = token.sub;
        if (typeof token.passwordAccountId === 'string') session.user.passwordAccountId = token.passwordAccountId;
        if (typeof token.username === 'string') session.user.username = token.username;
        if (typeof token.githubId === 'number') session.user.githubId = token.githubId;
      }
      return session;
    },
  },
  pages: {
    signIn: '/console',
  },
});
