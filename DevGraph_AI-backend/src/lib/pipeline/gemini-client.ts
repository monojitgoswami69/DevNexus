/**
 * Gemini client wrapper with multi-key round-robin support.
 *
 * Supports multiple API keys via GEMINI_API_KEYS (comma-separated) or
 * GEMINI_API_KEY (single, backward-compatible). Keys are rotated round-robin
 * with per-key rate limiting, so N keys = N×15 RPM throughput.
 *
 * Features:
 *   - Lazy key parsing: the pool is built on first use, not at module init, so
 *     dotenv files loaded by the entrypoint are always visible.
 *   - Per-key rate limiter (4.1s between calls on the SAME key)
 *   - Mutex-safe round-robin counter (no race conditions under concurrency)
 *   - Automatic key disabling on 429/quota errors (60s cooldown)
 *   - Permanent disable on 401/403 (bad key) — but never on model-not-found
 *   - Bounded retry budgets: real failures and key-switch failures are counted
 *     separately, so neither can spin forever
 *   - Fails fast when every key is permanently invalid instead of sleeping
 */

import { GoogleGenAI } from "@google/genai";
import { estimateTokens, TOKEN_BUDGET } from "@/lib/pipeline/token-budget";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const MIN_CALL_INTERVAL_MS = 4100; // 15 RPM per key
const KEY_COOLDOWN_MS = 60_000;    // Disable a key for 60s on 429

function getModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

// ─── Multi-key state ──────────────────────────────────────────────────────────

interface KeyState {
  apiKey: string;
  client: GoogleGenAI;
  lastCallTimestamp: number;
  disabled: boolean;
  disabledUntil: number;
  permanentlyDisabled: boolean;
  callCount: number;
}

function parseKeys(): string[] {
  const raw = process.env.GEMINI_API_KEYS ?? process.env.GEMINI_API_KEY ?? "";
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k && k !== "your_gemini_api_key_here");
}

/**
 * Built lazily on first use. Module-level initialisation would freeze the key
 * list before the entrypoint's dotenv load runs (ESM evaluates every static
 * import before module-body code), silently producing an empty pool.
 */
let keyStates: KeyState[] | null = null;

function getKeyStates(): KeyState[] {
  if (!keyStates) {
    keyStates = parseKeys().map((apiKey) => ({
      apiKey,
      client: new GoogleGenAI({ apiKey }),
      lastCallTimestamp: 0,
      disabled: false,
      disabledUntil: 0,
      permanentlyDisabled: false,
      callCount: 0,
    }));
  }
  return keyStates;
}

/** Number of active API keys — used to set concurrency in the analysis stage. */
export function getKeyCount(): number {
  return getKeyStates().length;
}

export interface GeminiAvailability {
  available: boolean;
  reason: string | null;
  keyCount: number;
}

export function checkGeminiAvailability(): GeminiAvailability {
  const states = getKeyStates();
  if (!states.length) {
    return {
      available: false,
      reason: "No GEMINI_API_KEYS or GEMINI_API_KEY set; running in degraded (offline) mode.",
      keyCount: 0,
    };
  }
  return { available: true, reason: null, keyCount: states.length };
}

// ─── Mutex-safe key acquisition ───────────────────────────────────────────────

// Promise chain that serializes key selection — prevents concurrent workers
// from grabbing the same key simultaneously.
let acquireChain: Promise<number> = Promise.resolve(0);

export class GeminiUnavailableError extends Error {
  readonly code = 'GEMINI_UNAVAILABLE';
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "GeminiUnavailableError";
    this.retryable = retryable;
  }
}

/**
 * Thrown when the configured model does not exist (HTTP 404). This is a
 * configuration error, not a key problem — disabling every key for it would
 * take the whole pool down over a typo.
 */
export class GeminiConfigError extends Error { readonly code = 'GEMINI_CONFIGURATION'; }

function allPermanentlyDisabled(states: KeyState[]): boolean {
  return states.length > 0 && states.every((s) => s.permanentlyDisabled);
}

/**
 * Acquires the next available API key. Round-robin with per-key rate limiting.
 * Blocks until a key is available (rate limit respected + not disabled).
 *
 * Thread-safe via promise chaining — concurrent workers are serialized through
 * the acquire chain, each getting a distinct key when possible.
 */
async function acquireKey(): Promise<number> {
  const states = getKeyStates();
  if (!states.length) {
    throw new GeminiUnavailableError("No Gemini API keys are configured.", false);
  }
  if (allPermanentlyDisabled(states)) {
    throw new GeminiUnavailableError(
      `All ${states.length} Gemini API key(s) were rejected (401/403). Fix the keys and restart.`,
      false,
    );
  }

  const previous = acquireChain;
  let resolve!: (n: number) => void;
  acquireChain = new Promise<number>((r) => { resolve = r; });

  try {
    await previous;

    const now = Date.now();

    // Re-enable any keys whose cooldown has expired
    for (const state of states) {
      if (state.disabled && !state.permanentlyDisabled && now >= state.disabledUntil) {
        state.disabled = false;
      }
    }

    // Find the best available key: not disabled, with the most elapsed time
    // since its last call (least likely to need waiting).
    let bestIndex = -1;
    let bestElapsed = -1;

    for (const [i, state] of states.entries()) {
      if (state.disabled) continue;

      const elapsed = now - state.lastCallTimestamp;
      if (elapsed > bestElapsed) {
        bestElapsed = elapsed;
        bestIndex = i;
      }
    }

    // If every key is cooling down, wait for the soonest *temporary* recovery.
    if (bestIndex === -1) {
      let soonestRecovery = Infinity;
      let soonestIndex = -1;
      for (const [i, state] of states.entries()) {
        if (state.permanentlyDisabled) continue;
        if (state.disabledUntil < soonestRecovery) {
          soonestRecovery = state.disabledUntil;
          soonestIndex = i;
        }
      }
      if (soonestIndex === -1) {
        throw new GeminiUnavailableError(
          "All Gemini API keys are invalid or cooling down with no recovery scheduled.",
          false,
        );
      }
      const wait = soonestRecovery - now;
      if (wait > 0) await sleep(wait);
      const recovered = states[soonestIndex]!; // selected from this fixed pool above
      recovered.disabled = false;
      recovered.lastCallTimestamp = 0; // reset so it's immediately available
      bestIndex = soonestIndex;
    }

    // Per-key rate limit: wait if this key was used too recently
    const state = states[bestIndex]!; // selected or recovered above, otherwise acquisition throws
    const elapsed = Date.now() - state.lastCallTimestamp;
    if (elapsed < MIN_CALL_INTERVAL_MS) {
      await sleep(MIN_CALL_INTERVAL_MS - elapsed);
    }
    state.lastCallTimestamp = Date.now();
    state.callCount++;

    resolve(bestIndex);
    return bestIndex;
  } catch (e) {
    // Release the chain so later callers are not blocked behind a thrown acquire.
    resolve(-1);
    throw e;
  }
}

/** Disables a key after a 429/quota error. */
function disableKey(index: number, durationMs: number = KEY_COOLDOWN_MS): void {
  const state = getKeyStates()[index]!; // index returned by acquireKey on this fixed pool
  state.disabled = true;
  state.disabledUntil = Date.now() + durationMs;
}

/** Permanently disables a key (401/403 — bad key). */
function permanentlyDisableKey(index: number): void {
  const state = getKeyStates()[index]!; // index returned by acquireKey on this fixed pool
  state.disabled = true;
  state.disabledUntil = Number.MAX_SAFE_INTEGER;
  state.permanentlyDisabled = true;
}

// ─── Gemini call with multi-key support ──────────────────────────────────────

export interface CallOptions {
  retries?: number;
  timeoutMs?: number;
}

export interface CallResult {
  text: string;
  attempts: number;
  promptTokens: number;
  keyIndex: number;
}

const DEFAULT_RETRIES = 2;
const DEFAULT_TIMEOUT_MS = 60_000;

function classifyFailure(error: unknown): { unavailable: boolean; retryable: boolean; isQuota: boolean; isBadKey: boolean; isModelNotFound: boolean } {
  const text = String(error);
  const isQuota = /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(text);
  // Only credential-level failures permanently disable a key. A 404 (bad model
  // name) or a network error must not take out every key in the pool.
  const isBadKey = /\b(401|403)\b|PERMISSION_DENIED/i.test(text);
  const isModelNotFound = /\b404\b|NOT_FOUND/i.test(text);
  const isTransient = /\b(500|502|503|504)\b|UNAVAILABLE|INTERNAL/i.test(text)
    || /timed out|ETIMEDOUT|ECONNRESET|ENOTFOUND|fetch failed/i.test(text);
  return {
    unavailable: isQuota || isBadKey || isTransient,
    retryable: isQuota || isTransient,
    isQuota,
    isBadKey,
    isModelNotFound: isModelNotFound && !isQuota && !isBadKey,
  };
}

/**
 * Single Gemini call with multi-key rotation.
 *
 * Two separate budgets bound the loop:
 *   - `retries + 1` for real failures (transient errors, empty responses)
 *   - one extra round across the pool for key-switch failures (quota/bad key),
 *     so a request that rate-limits every key gives up instead of spinning.
 */
export async function callGemini(prompt: string, opts: CallOptions = {}): Promise<CallResult> {
  const promptTokens = estimateTokens(prompt);
  if (promptTokens > TOKEN_BUDGET.maxPromptTokens) {
    throw new Error(
      `Prompt of ~${promptTokens} tokens exceeds the ${TOKEN_BUDGET.maxPromptTokens}-token ceiling. Chunk the input before calling Gemini.`,
    );
  }

  const retries = opts.retries ?? DEFAULT_RETRIES;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const states = getKeyStates();
  let failureBudget = retries + 1;
  let keyBudget = states.length + 1;
  let attempts = 0;
  let lastError: unknown = null;

  while (true) {
    let keyIndex: number;
    try {
      keyIndex = await acquireKey();
    } catch (e) {
      if (e instanceof GeminiUnavailableError) throw e;
      throw new GeminiUnavailableError(`Could not acquire a Gemini key: ${String(e).slice(0, 200)}`, true);
    }
    const state = states[keyIndex]!; // successful acquisition selects from states

    try {
      attempts++;
      const response = await withTimeout(
        state.client.models.generateContent({
          model: getModel(),
          contents: prompt,
        }),
        timeoutMs,
      );
      const text = response.text ?? "";
      if (!text.trim()) throw new Error("Gemini returned an empty response.");
      return { text, attempts, promptTokens, keyIndex };
    } catch (e) {
      lastError = e;
      const { isQuota, isBadKey, isModelNotFound, retryable, unavailable } = classifyFailure(e);

      if (isModelNotFound) {
        // Wrong model name — retrying or disabling keys cannot fix it.
        throw new GeminiConfigError(
          `Gemini model '${getModel()}' was not found (404). Check GEMINI_MODEL. Original error: ${String(e).slice(0, 200)}`,
        );
      }

      if (isBadKey) {
        permanentlyDisableKey(keyIndex);
        console.error(`Gemini key #${keyIndex} permanently disabled (401/403).`);
        keyBudget--;
        if (keyBudget <= 0 || allPermanentlyDisabled(states)) {
          throw new GeminiUnavailableError(
            `Gemini request failed: every API key was rejected. ${String(lastError).slice(0, 200)}`,
            false,
          );
        }
        continue;
      }

      if (isQuota) {
        disableKey(keyIndex);
        keyBudget--;
        if (keyBudget <= 0) {
          throw new GeminiUnavailableError(
            `Gemini quota exhausted across ${states.length} key(s) after ${attempts} attempt(s).`,
            true,
          );
        }
        continue;
      }

      // Real failure — consume the failure budget.
      failureBudget--;
      if (failureBudget <= 0) {
        if (unavailable) {
          throw new GeminiUnavailableError(
            `Gemini was unavailable after ${attempts} attempt(s) across ${states.length} key(s): ${String(lastError).slice(0, 300)}`,
            retryable,
          );
        }
        throw new Error(`Gemini call failed after ${attempts} attempt(s): ${String(lastError)}`);
      }
      if (retryable) {
        await sleep(Math.min(1000 * 2 ** (retries - failureBudget), 20_000));
      }
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Gemini call timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ─── Concurrency limiter (exported for stage5) ───────────────────────────────

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      // The shared cursor is incremented synchronously after checking the bound.
      results[index] = await fn(items[index]!, index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Recommended concurrency based on available API keys. */
export function recommendedConcurrency(): number {
  return Math.max(1, getKeyCount());
}
