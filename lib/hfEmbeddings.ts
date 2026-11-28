import { EMBEDDING_DIMS, EMBEDDING_MODEL, EMBEDDING_QUERY_PREFIX } from "../shared/graph-search";

type Extractor = (texts: string[], options: { pooling: "cls" | "mean"; normalize: boolean }) => Promise<{
  tolist(): number[][];
}>;

const extractors = new Map<string, Promise<Extractor>>();

async function getExtractor(model: string): Promise<Extractor> {
  let pending = extractors.get(model);
  if (!pending) {
    pending = (async () => {
      const { pipeline } = await import("@huggingface/transformers");
      return await pipeline("feature-extraction", model, { dtype: "q8" }) as unknown as Extractor;
    })();
    extractors.set(model, pending);
  }
  try {
    return await pending;
  } catch (error) {
    extractors.delete(model);
    throw error;
  }
}

export async function embedQueryText(
  query: string,
  options: { model?: string; expectedDims?: number; signal?: AbortSignal } = {},
): Promise<number[] | null> {
  if (process.env.DEVATLAS_EMBEDDINGS === "0") return null;
  const model = options.model || EMBEDDING_MODEL;
  const expectedDims = options.expectedDims ?? EMBEDDING_DIMS;
  const text = model.includes("bge") ? `${EMBEDDING_QUERY_PREFIX}${query.trim()}` : query.trim();
  if (!text) return null;
  try {
    options.signal?.throwIfAborted();
    const extract = await getExtractor(model);
    options.signal?.throwIfAborted();
    const output = await extract([text], { pooling: "cls", normalize: true });
    const vector = output.tolist()[0];
    if (!vector || vector.length !== expectedDims || !vector.every((n) => Number.isFinite(n))) {
      return null;
    }
    return vector;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return null;
  }
}
