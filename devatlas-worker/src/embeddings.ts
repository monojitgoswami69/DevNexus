import type { GraphData, GraphEmbeddings, GraphNode } from "../../shared/graph-types";
import { buildNodeEmbeddingText, EMBEDDING_DIMS, EMBEDDING_MODEL } from "../../shared/graph-search";

const MAX_EMBEDDING_NODES = 5_000;
const BATCH_SIZE = 32;

type Extractor = (texts: string[], options: { pooling: "cls" | "mean"; normalize: boolean }) => Promise<{
  tolist(): number[][];
}>;

let extractorPromise: Promise<Extractor> | undefined;

async function getExtractor(): Promise<Extractor> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline } = await import("@huggingface/transformers");
      return await pipeline("feature-extraction", EMBEDDING_MODEL, { dtype: "q8" }) as unknown as Extractor;
    })();
  }
  try {
    return await extractorPromise;
  } catch (error) {
    extractorPromise = undefined;
    throw error;
  }
}

export type BatchEmbedder = (texts: string[], signal?: AbortSignal) => Promise<number[][]>;

async function defaultBatchEmbedder(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  signal?.throwIfAborted();
  const extract = await getExtractor();
  signal?.throwIfAborted();
  const output = await extract(texts, { pooling: "cls", normalize: true });
  return output.tolist();
}

export async function generateGraphEmbeddings(
  graph: { nodes: readonly GraphNode[] } | Pick<GraphData, "nodes">,
  options: {
    signal?: AbortSignal;
    embedder?: BatchEmbedder;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<GraphEmbeddings | undefined> {
  if (process.env.DEVATLAS_EMBEDDINGS === "0") return undefined;
  if (!options.embedder && (process.env.NODE_ENV === "test" || process.env.NODE_TEST_CONTEXT ||
      process.argv.includes("--test") ||
      process.argv.some((arg) => arg.includes("verify-gold") || arg.includes("gold-pipeline")))) {
    return undefined;
  }
  const nodes = graph.nodes;
  if (!nodes.length || nodes.length > MAX_EMBEDDING_NODES) return undefined;

  const embedBatch = options.embedder ?? defaultBatchEmbedder;
  const vectors: Record<string, number[]> = Object.create(null) as Record<string, number[]>;
  try {
    for (let offset = 0; offset < nodes.length; offset += BATCH_SIZE) {
      options.signal?.throwIfAborted();
      const slice = nodes.slice(offset, offset + BATCH_SIZE);
      const texts = slice.map((node) => buildNodeEmbeddingText(node));
      const batchVectors = await embedBatch(texts, options.signal);
      if (batchVectors.length !== slice.length) return undefined;
      for (let i = 0; i < slice.length; i++) {
        const vector = batchVectors[i];
        if (!vector || vector.length !== EMBEDDING_DIMS || !vector.every((n) => Number.isFinite(n))) {
          return undefined;
        }
        vectors[slice[i]!.id] = vector.map((n) => Math.round(n * 1e6) / 1e6);
      }
      options.onProgress?.(Math.min(offset + slice.length, nodes.length), nodes.length);
    }
    return { model: EMBEDDING_MODEL, dims: EMBEDDING_DIMS, vectors };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return undefined;
  }
}
