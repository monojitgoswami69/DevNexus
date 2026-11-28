// Keep the existing node entrypoint; load the same TypeScript graph as the app.
import { tsImport } from 'tsx/esm/api';

try {
  const { precomputeEmbeddings } = await tsImport('./precompute-embeddings.mts', import.meta.url);
  await precomputeEmbeddings();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Embedding precomputation failed.');
  process.exitCode = 1;
}
