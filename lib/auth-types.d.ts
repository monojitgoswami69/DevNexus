import type { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: NonNullable<DefaultSession['user']> & { username?: string; githubId?: number; passwordAccountId?: string };
  }
}
