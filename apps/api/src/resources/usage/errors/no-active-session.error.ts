import { BadRequestException } from '@nestjs/common';

/** A stop without a usageId found no session running on the machine at all. Same answer as before for every caller. */
export class NoActiveSessionError extends BadRequestException {
  constructor() {
    super('No active session found');
  }
}
