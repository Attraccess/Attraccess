import { ForbiddenException } from '@nestjs/common';

/** Machine-readable code of `NotAllowedToForceEndError` (field `code` of the 403 body). */
export const NOT_ALLOWED_TO_FORCE_END = 'NOT_ALLOWED_TO_FORCE_END';

/** Only people who manage the machine may end a session although its device did not do its part. */
export class NotAllowedToForceEndError extends ForbiddenException {
  constructor() {
    super({
      statusCode: 403,
      error: 'Forbidden',
      code: NOT_ALLOWED_TO_FORCE_END,
      message: 'Only people who manage this machine may force the end of a session',
    });
  }
}
