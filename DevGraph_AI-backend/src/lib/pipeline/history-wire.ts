import type { CommitDetail } from '@/lib/types';

type HistoryCode = 'HISTORY_INVALID_RESPONSE' | 'HISTORY_HTTP_ERROR' | 'HISTORY_UNAVAILABLE';
export interface HistoryIssue { code: HistoryCode; detail: string }

export class HistoryError extends Error {
  constructor(readonly code: HistoryCode, message: string) { super(message); }
}

function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function invalid(): never { throw new HistoryError('HISTORY_INVALID_RESPONSE', 'Invalid GitHub history response'); }

export function commitPage(value: unknown): { sha: string; commit: CommitDetail }[] {
  if (!Array.isArray(value)) return invalid();
  return value.map((v: unknown) => {
    if (!record(v) || typeof v.sha !== 'string' || !v.sha || !record(v.commit) || typeof v.commit.message !== 'string') return invalid();
    const author = v.commit.author;
    let name = 'unknown', timestamp = '';
    if (author != null) {
      if (!record(author) || typeof author.name !== 'string' || typeof author.date !== 'string') return invalid();
      name = author.name;
      timestamp = author.date;
    }
    return { sha: v.sha, commit: { sha: v.sha.slice(0, 10), author: name, timestamp,
      message: v.commit.message.split('\n')[0] ?? '', ai_commit_analysis: '' } };
  });
}

export function changedFiles(value: unknown): string[] {
  if (!record(value) || !Array.isArray(value.files)) return invalid();
  return value.files.map((f: unknown) => record(f) && typeof f.filename === 'string' && f.filename ? f.filename : invalid());
}

export function historyIssue(error: unknown): HistoryIssue {
  if (error instanceof HistoryError) return { code: error.code, detail: error.message };
  if (error instanceof SyntaxError) return { code: 'HISTORY_INVALID_RESPONSE', detail: 'Invalid GitHub history JSON' };
  return { code: 'HISTORY_UNAVAILABLE', detail: 'GitHub history request did not complete' };
}
