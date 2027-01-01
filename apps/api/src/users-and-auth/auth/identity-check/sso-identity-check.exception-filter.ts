import { ArgumentsHost, Catch, ExceptionFilter, ForbiddenException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { oneLogLine } from '../sso/one-log-line';
import { SsoConfirmationService } from './sso-confirmation.service';
import { pendingSsoIdentityCheck, type PendingSsoIdentityCheck } from './sso-identity-check-request';

/** The provider refused, the user cancelled, or the answer did not verify. */
export class SsoIdentityCheckFailedException extends ForbiddenException {
  constructor(readonly check: PendingSsoIdentityCheck) {
    super('SsoConfirmationFailed');
  }
}

/** Stops a failed SSO callback that answers an identity check, before it is handled as a failed sign-in. */
export function assertSsoIdentityCheckAnswered(
  request: object | undefined,
  err: unknown,
  user: unknown,
  logger: Logger,
): void {
  const check = pendingSsoIdentityCheck(request);
  if (!check || (!err && user)) return;
  const reason = (err as Error | null)?.message ?? 'refused by the provider';
  logger.warn(`SSO identity check of user ${check.userId} failed: ${oneLogLine(reason)}`);
  throw new SsoIdentityCheckFailedException(check);
}

/** Brings the browser back to the account page after a failed SSO identity check. Nothing has changed by then. */
@Catch(SsoIdentityCheckFailedException)
export class SsoIdentityCheckExceptionFilter implements ExceptionFilter {
  constructor(private readonly confirmation: SsoConfirmationService) {}

  async catch(exception: SsoIdentityCheckFailedException, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    try {
      await this.confirmation.fail(exception.check, http.getRequest<Request>(), response);
    } catch {
      // No page to return to (no application URL configured): answer the refusal itself.
      response.status(exception.getStatus()).json(exception.getResponse());
    }
  }
}
