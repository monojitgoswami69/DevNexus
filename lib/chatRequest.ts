import { GraphValidationError, parseGraphData } from './graphValidation';
import { getDemoGraphData } from './graphStore';
import { isRecord } from './wire';

function isHistoryMessage(value: unknown): value is { role: 'user' | 'bot'; text: string } {
  return isRecord(value) && (value.role === 'user' || value.role === 'bot') && typeof value.text === 'string' && value.text.length <= 8000;
}

export class RequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
  get code() { return this.status === 413 ? 'BODY_TOO_LARGE' : this.status === 401 ? 'SESSION_REQUIRED' : 'INVALID_CHAT_REQUEST'; }
}
export async function readChatRequest(
  request: Request,
  authenticated: boolean,
  readIndex?: (id: string) => Promise<ReturnType<typeof parseGraphData>>,
) {
  const limit = 8_000_000;
  if (Number(request.headers.get('content-length')) > limit) throw new RequestError('Chat request too large', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError('JSON body required');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new RequestError('Chat request too large', 413); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new RequestError('Invalid JSON'); }
  if (!isRecord(body)) throw new RequestError('Expected an object');
  if (typeof body.query !== 'string' || !body.query.trim() || body.query.length > 4000) throw new RequestError('Query must be 1–4000 characters');
  const history = body.history ?? [];
  if (!Array.isArray(history) || history.length > 100 || !history.every(isHistoryMessage)) throw new RequestError('Invalid conversation history');
  const isDemo = body.mode === 'demo' || (body.mode === undefined && body.graph === undefined && body.indexId === undefined);
  if (!isDemo && !authenticated) throw new RequestError('Sign in to chat with an indexed graph', 401);
  if (!isDemo && body.mode !== 'indexed') throw new RequestError('Unknown graph mode');
  if (body.indexId !== undefined && (isDemo || !readIndex || typeof body.indexId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(body.indexId) || body.graph !== undefined)) {
    throw new RequestError('Invalid index reference');
  }
  try {
    const graph = isDemo ? getDemoGraphData()
      : typeof body.indexId === 'string' && readIndex ? await readIndex(body.indexId) : parseGraphData(body.graph);
    return {
      query: body.query.trim(),
      history: history.slice(-6),
      graph,
      // Anonymous demos never consume model quota or accept arbitrary graphs.
      localOnly: !authenticated,
    };
  } catch (error) {
    if (error instanceof GraphValidationError) throw new RequestError(error.message);
    throw error;
  }
}
