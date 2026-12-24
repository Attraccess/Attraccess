import { ExternalEffectFailureError } from '../../flows/errors/external-effect-failure.error';

/** What a person whose try to end a session failed may do about it. */
export interface FailedSessionEndDetails {
  /** The session that keeps running: the part a project switch moved it on to, not always the one that was named. */
  usageId: number;
  /** Whether the person may force the end (`force: true`). */
  canForceEnd: boolean;
}

/** A device did not do its part when a session was to end: the session keeps running and may be ended again. */
export class SessionEndFailedError extends ExternalEffectFailureError {
  constructor(
    error: ExternalEffectFailureError,
    readonly details: FailedSessionEndDetails,
  ) {
    super(error.message, error.cause, error.failureKind, { ...details });
  }
}
