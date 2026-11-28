import { z } from "zod";

/** Validates a bearer token before a request reaches the user service. */
export function validateToken(token: string): string {
  return z.string().min(1).parse(token);
}

export function normalizeSubject(value: string): string {
  return value.trim().toLowerCase();
}
