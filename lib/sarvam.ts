import { SarvamAI, SarvamAIClient } from "sarvamai";

export const SARVAM_MODEL = "deepseekv4.1-flash-1017";

const NONE_REASONING_MODELS = new Set<string>([
  SarvamAI.V2ModelIds.Deepseekv41Flash1017,
  SarvamAI.V2ModelIds.Deepseekv41Flash1017Interactive,
  SarvamAI.V2ModelIds.Deepseekv4Pro,
  SarvamAI.V2ModelIds.Qwen3827B,
]);
const LOW_REASONING_MODELS = new Set<string>([
  SarvamAI.V2ModelIds.Glm53,
  SarvamAI.V2ModelIds.Glm53Flash,
  SarvamAI.V2ModelIds.KimiK31Pro,
]);

export function getSarvamKey(): string | undefined {
  return process.env.SARVAM_API_KEY?.trim() || undefined;
}

export function getSarvamModel(): SarvamAI.V2ModelIds {
  const configured = process.env.SARVAM_MODEL?.trim() || SARVAM_MODEL;
  const match = Object.values(SarvamAI.V2ModelIds).find((id) => id === configured);
  if (!match) throw new Error("SARVAM_MODEL is not a supported Chat Completion V2 model");
  return match;
}

export function getSarvamReasoningEffort(model: SarvamAI.V2ModelIds): SarvamAI.ReasoningEffort | undefined {
  if (NONE_REASONING_MODELS.has(model)) return "none";
  if (LOW_REASONING_MODELS.has(model)) return "low";
  return undefined;
}

export async function sarvamCompletion(
  apiKey: string,
  request: SarvamAI.CreateChatCompletionV2Request,
  signal?: AbortSignal,
): Promise<SarvamAI.CreateChatCompletionV2Response> {
  signal?.throwIfAborted();
  const client = new SarvamAIClient({
    apiSubscriptionKey: apiKey,
    // The SDK currently clears its timeout only when its fetch hook resolves.
    fetch: async (input, init) => {
      try {
        return await fetch(input, init);
      } catch {
        return new Response(null, { status: signal?.aborted ? 499 : init?.signal?.aborted ? 408 : 503 });
      }
    },
  });
  try {
    return await client.chat.completionsV2({ ...request, stream: false }, {
      maxRetries: 0,
      timeoutInSeconds: 40,
      ...(signal ? { abortSignal: signal } : {}),
    });
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  }
}
