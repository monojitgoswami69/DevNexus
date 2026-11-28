/** Deliberately shares a name with auth.validateToken to test file-scoped IDs. */
export function validateToken(value: string): string {
  return value;
}
