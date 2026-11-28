import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { users } from './schema';
import { anonymousKey, rateLimit } from './rateLimit';


const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const ATTEMPT_WINDOW_MS = 10 * 60_000;

export function readPasswordCredentials(email: unknown, password: unknown) {
  if (typeof email !== 'string' || typeof password !== 'string') return null;
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalizedEmail)) return null;
  if (password.length < 12 || Buffer.byteLength(password) > 1024) return null;
  return { email: normalizedEmail, password };
}

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function registerPasswordAccount(email: string, password: string) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  const [user] = await db.insert(users).values({
    username: `email:${email}`,
    email,
    loginEmail: email,
    passwordHash: `scrypt-v1:${salt.toString('hex')}:${key.toString('hex')}`,
  }).onConflictDoNothing().returning();
  return user ? { id: user.id } : null;
}

export async function authenticatePasswordAccount(credentials: Record<string, unknown>, request: Request) {
  const input = readPasswordCredentials(credentials.email, credentials.password);
  if (!input || !rateLimit(anonymousKey(request, 'password-sign-in'), 30, ATTEMPT_WINDOW_MS).allowed ||
    !rateLimit(`password-sign-in-email:${input.email}`, 10, ATTEMPT_WINDOW_MS).allowed) return null;

  const [account] = await db.select({ id: users.id, passwordHash: users.passwordHash }).from(users)
    .where(eq(users.loginEmail, input.email)).limit(1);
  const stored = account?.passwordHash?.match(/^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/);
  const salt = stored ? Buffer.from(stored[1]!, 'hex') : Buffer.alloc(16);
  const expected = stored ? Buffer.from(stored[2]!, 'hex') : Buffer.alloc(KEY_LENGTH);
  const key = await deriveKey(input.password, salt);
  if (!timingSafeEqual(key, expected) || !stored || !account) return null;

  return { id: account.id, email: input.email, name: input.email.slice(0, input.email.indexOf('@')) };
}
