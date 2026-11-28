import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { getDemoGraphData } from '../lib/graphStore';
import { isRecord } from '../lib/wire';

const model = 'models/gemini-embedding-2';
const url = `https://generativelanguage.googleapis.com/v1beta/${model}:batchEmbedContents`;

function vectors(value: unknown, count: number): number[][] {
  if (!isRecord(value) || !Array.isArray(value.embeddings) || value.embeddings.length !== count) {
    throw new Error('EMBEDDING_RESPONSE_INVALID: wrong batch length');
  }
  return value.embeddings.map((item: unknown) => {
    if (!isRecord(item) || !Array.isArray(item.values) || item.values.length !== 768 ||
        !item.values.every(n => typeof n === 'number' && Number.isFinite(n))) {
      throw new Error('EMBEDDING_RESPONSE_INVALID: expected a finite 768-dimensional vector');
    }
    return item.values;
  });
}

export async function generateDemoEmbeddings(key: string, request = fetch, wait: (ms: number) => Promise<void> = sleep) {
  const { nodes } = getDemoGraphData();
  const output: Record<string, number[]> = {};
  for (let offset = 0; offset < nodes.length; offset += 10) {
    const batch = nodes.slice(offset, offset + 10);
    const requests = batch.map(n => ({ model, content: { parts: [{ text: `${n.name} (${n.type}): ${n.ai_analysis}` }] }, outputDimensionality: 768 }));
    for (let attempt = 0; ; attempt++) {
      const response = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ requests }), signal: AbortSignal.timeout(60_000) });
      if (response.ok) {
        const values = vectors(await response.json(), batch.length);
        batch.forEach((n, i) => { output[n.id] = values[i]!; }); // validated one vector per input above
        break;
      }
      if (attempt >= 2 || (response.status !== 429 && response.status < 500)) {
        throw new Error(`EMBEDDING_REQUEST_FAILED: HTTP ${response.status}`);
      }
      await wait(60_000);
    }
    if (offset + batch.length < nodes.length) await wait(2_000);
  }
  return output;
}

export async function precomputeEmbeddings() {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'your_gemini_api_key_here') throw new Error('Set GEMINI_API_KEY in the process environment.');
  const map = await generateDemoEmbeddings(key);
  await writeFile(new URL('../lib/embeddings.json', import.meta.url), JSON.stringify(map));
  console.log(`Saved ${Object.keys(map).length} demo embeddings.`);
}
