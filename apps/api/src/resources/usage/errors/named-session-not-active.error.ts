import { BadRequestException } from '@nestjs/common';

/** A stop named a session that is not running on this machine (any more). Same answer as before for every caller. */
export class NamedSessionNotActiveError extends BadRequestException {
  constructor() {
    super('No active session found');
  }
}

/**
 * A reader stop named the card holder's own session, and neither it nor a continuation of a project switch runs any
 * more: nothing was ended. Readers get the code `SESSION_ALREADY_ENDED` for it.
 */
export class OwnSessionAlreadyEndedError extends NamedSessionNotActiveError {}
