import { ConflictException } from '@nestjs/common';

/** ATT-1421: the running session is no longer on the project the caller of a project change saw it on. */
export class SessionProjectChangedError extends ConflictException {
  constructor() {
    super('The project of this session was changed meanwhile');
  }
}
