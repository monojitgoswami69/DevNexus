import { SarvamAIClient, type SarvamAI } from "sarvamai";

export const SARVAM_MODEL = "deepseekv4.1-flash-1017";

export function getSarvamKey(): string | undefined {
  return process.env.SARVAM_API_KEY?.trim() || undefined;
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
