import { ForbiddenException } from '@nestjs/common';

/** Machine-readable code of `OwnSessionFormRequiredError` (field `code` of the 403 body). */
export const OWN_SESSION_FORM_REQUIRED = 'OWN_SESSION_FORM_REQUIRED';

/** The end form may be skipped only for somebody else's session, also by administrators. */
export class OwnSessionFormRequiredError extends ForbiddenException {
  constructor() {
    super({
      statusCode: 403,
      error: 'Forbidden',
      code: OWN_SESSION_FORM_REQUIRED,
      message: 'The form of your own session cannot be skipped',
    });
  }
}
