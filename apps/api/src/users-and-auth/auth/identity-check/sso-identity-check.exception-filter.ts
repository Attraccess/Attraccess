import { ArgumentsHost, Catch, ExceptionFilter, ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SsoConfirmationService } from './sso-confirmation.service';
import type { PendingSsoIdentityCheck } from './sso-identity-check-request';

/** The provider refused, the user cancelled, or the answer did not verify. */
export class SsoIdentityCheckFailedException extends ForbiddenException {
  constructor(readonly check: PendingSsoIdentityCheck) {
    super('SsoConfirmationFailed');
  }
}

/** Brings the browser back to the account page after a failed SSO identity check. Nothing has changed by then. */
@Catch(SsoIdentityCheckFailedException)
export class SsoIdentityCheckExceptionFilter implements ExceptionFilter {
  constructor(private readonly confirmation: SsoConfirmationService) {}

  async catch(exception: SsoIdentityCheckFailedException, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    try {
      await this.confirmation.returnToAccount(
        exception.check,
        http.getRequest<Request>(),
        response,
        'SsoConfirmationFailed',
      );
    } catch {
      // No page to return to (no application URL configured): answer the refusal itself.
      response.status(exception.getStatus()).json(exception.getResponse());
    }
  }
}
