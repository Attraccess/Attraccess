import { BadRequestException } from '@nestjs/common';

/** A stop named a session that is not running on this machine (any more). Same answer as before for every caller. */
export class NamedSessionNotActiveError extends BadRequestException {
  constructor(response: string | Record<string, unknown> = 'No active session found') {
    super(response);
  }
}
