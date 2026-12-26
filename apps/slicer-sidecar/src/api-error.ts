import type { SliceErrorCode } from '@attraccess/slicer-contract';

const STATUS: Record<SliceErrorCode, number> = {
  unauthorized: 401,
  bad_request: 400,
  unknown_profile: 422,
  too_large: 413,
  too_complex: 422,
  busy: 429,
  timeout: 504,
  slicer_failed: 422,
};

/** A refusal; the message never names a path or a secret. */
export class ApiError extends Error {
  constructor(
    readonly code: SliceErrorCode,
    message: string,
    readonly returnCode?: number,
    /** What the log says instead of the message, when that may name a model. */
    private readonly logged = message,
  ) {
    super(message);
  }

  get status(): number {
    return STATUS[this.code];
  }

  get logLine(): string {
    return `${this.code}, ${this.returnCode === undefined ? '' : `return code ${this.returnCode}, `}${this.logged}`;
  }
}
