import { LifecycleInProgressError } from '../../../../resources/usage/errors/lifecycle-in-progress.error';
import { MachineBusyError } from '../../../../resources/usage/errors/machine-busy.error';
import { NamedSessionNotActiveError } from '../../../../resources/usage/errors/named-session-not-active.error';
import { NoActiveSessionError } from '../../../../resources/usage/errors/no-active-session.error';
import { NoOwnActiveSessionError } from '../../../../resources/usage/errors/no-own-active-session.error';
import { NotAllowedToEndSessionError } from '../../../../resources/usage/errors/not-allowed-to-end-session.error';
import {
  OwnSessionAlreadyEndedError,
  SESSION_ALREADY_ENDED,
} from '../../../../resources/usage/errors/own-session-already-ended.error';
import {
  NOT_ALLOWED_TO_FORCE_END,
  NotAllowedToForceEndError,
} from '../../../../resources/usage/errors/not-allowed-to-force-end.error';
import { ProjectSwitchPendingError } from '../../../../resources/usage/errors/project-switch-pending.error';
import { SessionChangeInterruptedError } from '../../../../resources/usage/errors/session-change-interrupted.error';
import { SessionEndFailedError } from '../../../../resources/usage/errors/session-end-failed.error';
import {
  SESSION_END_DEVICE_FAILED,
  readerSessionEndFailure,
  type ReaderSessionEndFailure,
} from './reader-device-failure';

/** Codes a reader stop is refused with. The reader translates them; it never shows a server sentence. */
export const StopRefusalCode = {
  SESSION_CHANGE_IN_PROGRESS: 'SESSION_CHANGE_IN_PROGRESS',
  MACHINE_BUSY: 'MachineBusyError',
  SESSION_CHANGE_INTERRUPTED: 'SessionChangeInterruptedError',
  SESSION_ALREADY_ENDED,
  NO_OWN_ACTIVE_SESSION: 'NoOwnActiveSessionError',
  SESSION_NOT_ACTIVE: 'SESSION_NOT_ACTIVE',
  NOT_ALLOWED_TO_END_SESSION: 'NOT_ALLOWED_TO_END_SESSION',
  NOT_ALLOWED_TO_FORCE_END,
  /** A device did not do its part; only for readers with capabilities.sessionEndFailure. */
  SESSION_END_DEVICE_FAILED,
  STOP_FAILED: 'STOP_FAILED',
} as const;

export type StopRefusalCode = (typeof StopRefusalCode)[keyof typeof StopRefusalCode];

export interface StopRefusal {
  code: StopRefusalCode;
  /** Retryable, or the named session is gone: the resource's row is resent so the reader shows what runs now. */
  resendRow: boolean;
  /** What `SESSION_END_DEVICE_FAILED` is about. */
  failure?: ReaderSessionEndFailure;
}

/** The code a refused reader stop answers with; anything unknown is `STOP_FAILED`. */
export function stopRefusal(error: unknown, showsDeviceFailure = false): StopRefusal {
  if (error instanceof ProjectSwitchPendingError || error instanceof LifecycleInProgressError) {
    return { code: StopRefusalCode.SESSION_CHANGE_IN_PROGRESS, resendRow: true };
  }
  if (error instanceof MachineBusyError) return { code: StopRefusalCode.MACHINE_BUSY, resendRow: true };
  if (error instanceof SessionChangeInterruptedError) {
    return { code: StopRefusalCode.SESSION_CHANGE_INTERRUPTED, resendRow: true };
  }
  // Before NamedSessionNotActiveError, which it extends.
  if (error instanceof OwnSessionAlreadyEndedError)
    return { code: StopRefusalCode.SESSION_ALREADY_ENDED, resendRow: true };
  if (error instanceof NamedSessionNotActiveError || error instanceof NoActiveSessionError) {
    return { code: StopRefusalCode.SESSION_NOT_ACTIVE, resendRow: true };
  }
  if (error instanceof NoOwnActiveSessionError)
    return { code: StopRefusalCode.NO_OWN_ACTIVE_SESSION, resendRow: false };
  if (error instanceof NotAllowedToEndSessionError) {
    return { code: StopRefusalCode.NOT_ALLOWED_TO_END_SESSION, resendRow: false };
  }
  if (error instanceof NotAllowedToForceEndError) {
    return { code: StopRefusalCode.NOT_ALLOWED_TO_FORCE_END, resendRow: false };
  }
  if (error instanceof SessionEndFailedError && showsDeviceFailure) {
    return {
      code: StopRefusalCode.SESSION_END_DEVICE_FAILED,
      resendRow: false,
      failure: readerSessionEndFailure(error),
    };
  }
  return { code: StopRefusalCode.STOP_FAILED, resendRow: false };
}

/** Why a session could not be extended: the refusal code (SESSION_EXTENSION_EXCEEDS_MAXIMUM, ...) lets the reader say why. */
export function extensionRefusal(error: Error & { getResponse?: () => unknown }): string {
  const code = (error?.getResponse?.() as { code?: string } | undefined)?.code ?? stopRefusal(error).code;
  return code === StopRefusalCode.STOP_FAILED ? error.message : code;
}
