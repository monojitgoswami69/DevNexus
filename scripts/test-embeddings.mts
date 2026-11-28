import assert from 'node:assert/strict';
import { getDemoGraphData } from '../lib/graphStore';
import { generateDemoEmbeddings } from './precompute-embeddings.mts';

let calls = 0;
const waits: number[] = [];
const map = await generateDemoEmbeddings('fixture', async (_url, init) => {
  if (++calls === 1) return Response.json({}, { status: 429 });
  const { requests } = JSON.parse(String(init?.body));
  return Response.json({ embeddings: requests.map(() => ({ values: Array(768).fill(0.5) })) });
}, async ms => { waits.push(ms); });
assert.deepEqual(Object.keys(map), getDemoGraphData().nodes.map(n => n.id));
assert.equal(calls, 9);
assert.equal(waits.filter(ms => ms === 60_000).length, 1);
await assert.rejects(generateDemoEmbeddings('fixture', async () => Response.json({ embeddings: [] })), /wrong batch length/);
console.log('Demo embeddings: all 74 IDs, bounded retry and malformed response verified.');
