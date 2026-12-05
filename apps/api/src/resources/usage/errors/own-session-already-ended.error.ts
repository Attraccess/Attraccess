import { NamedSessionNotActiveError } from './named-session-not-active.error';

/** Machine-readable code of `OwnSessionAlreadyEndedError` (field `code` of the 400 body). */
export const SESSION_ALREADY_ENDED = 'SESSION_ALREADY_ENDED';

/**
 * A reader stop named the card holder's own session, and neither it nor a continuation of a project switch runs any
 * more: nothing was ended. The message stays the one of `NamedSessionNotActiveError`; readers get the `code`.
 */
export class OwnSessionAlreadyEndedError extends NamedSessionNotActiveError {
  constructor() {
    super({
      statusCode: 400,
      error: 'Bad Request',
      message: 'No active session found',
      code: SESSION_ALREADY_ENDED,
    });
  }
}
