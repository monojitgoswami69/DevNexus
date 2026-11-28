import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callGemini } from '../src/lib/pipeline/gemini-client';

test('a rate-limited single key is selected again after its cooldown', async (t) => {
  process.env.GEMINI_API_KEYS = 'synthetic-test-key';
  const start = Date.UTC(2026, 0, 1);
  let now = start;
  const requests: number[] = [];
  const realTimeout = globalThis.setTimeout;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (fn: () => void, ms: number) => {
    if (ms !== 60_000) return realTimeout(fn, ms);
    now += ms;
    return realTimeout(fn, 0);
  });
  t.mock.method(globalThis, 'fetch', async () => {
    requests.push(now - start);
    if (now - start < 60_000) {
      return Response.json({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
    }
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Recovered' }] } }] });
  });

  // Use a different request timeout so only the cooldown advances fake time.
  const result = await callGemini('fixture', { timeoutMs: 10_000 });
  assert.deepEqual(requests, [0, 60_000]);
  assert.ok(result.keyIndex >= 0, 'acquisition must return a valid pool index');
  assert.equal(result.keyIndex, 0);
  assert.equal(result.attempts, 2);
  assert.equal(result.text, 'Recovered');
});
