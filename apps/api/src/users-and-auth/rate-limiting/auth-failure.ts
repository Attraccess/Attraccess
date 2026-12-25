import { HttpException } from '@nestjs/common';
import { MailNotConfiguredException } from '../users/errors/mailNotConfigured.exception';

/**
 * Whether an authentication request failed because of the server (an outage, an internal error, missing mail settings)
 * and not because it was refused. Such a failure says nothing about the attempt: it must not count toward a lockout.
 */
export function isServerFailure(error: unknown): boolean {
  if (error instanceof MailNotConfiguredException) return true;
  return !(error instanceof HttpException) || error.getStatus() >= 500;
}
