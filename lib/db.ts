import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import postgres from 'postgres';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import * as schema from './schema';

// Lazy-initialize the database connection to avoid build-time errors
// when DATABASE_URL is not set (e.g. during `next build` without env vars)
type Database = ReturnType<typeof drizzle<typeof schema>> | ReturnType<typeof drizzlePostgres<typeof schema>>;
let _db: Database | null = null;

export function getDb() {
  if (!_db) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL environment variable is not set');
    }
    const url = process.env.DATABASE_URL;
    const driver = process.env.DATABASE_DRIVER;
    const hostname = new URL(url).hostname;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
    _db = driver === 'postgres' || (!driver && loopback)
      ? drizzlePostgres(postgres(url), { schema })
      : drizzle(neon(url), { schema });
  }
  return _db;
}

// Re-export as `db` for convenience — use in API routes only (not at module scope)
export const db = new Proxy({} as Database, {
  get(_target, prop) {
    return (getDb() as unknown as Record<string | symbol, unknown>)[prop];
  },
});
