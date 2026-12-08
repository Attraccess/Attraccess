import { ForbiddenException } from '@nestjs/common';

// The message is a wire contract: the frontend keys its api-errors translations off it (also as the `ssoError` query
// value of a refused SSO sign-in), and login.rate-limit.guard maps it to the `account_disabled` audit reason.
export class UserDisabledException extends ForbiddenException {
  constructor() {
    super('UserDisabledException');
  }
}
