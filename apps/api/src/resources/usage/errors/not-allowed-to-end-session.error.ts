import { ForbiddenException } from '@nestjs/common';

/** The caller neither owns nor supervises nor maintains the session they tried to end. */
export class NotAllowedToEndSessionError extends ForbiddenException {
  constructor() {
    super('You are not authorized to end this session');
  }
}
