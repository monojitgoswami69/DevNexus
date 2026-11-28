export class PipelineError extends Error {
  constructor(readonly code: 'SOURCE_UNREADABLE' | 'CALLBACK_REJECTED', message: string, cause?: unknown) {
    super(message, { cause });
  }
}
