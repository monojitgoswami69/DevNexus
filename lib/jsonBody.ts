import { isRecord } from './wire';

/** Mutation routes expect a JSON object before validating individual fields. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null);
  return isRecord(body) ? body : null;
}
