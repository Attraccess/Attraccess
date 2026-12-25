import { HttpException } from '@nestjs/common';
import { isInvalidInputError } from '../../database/persistence-errors';
import { MailNotConfiguredException } from '../users/errors/mailNotConfigured.exception';

/**
 * Whether an authentication request failed because of the server (an outage, an internal error, missing mail settings)
 * and not because it was refused. Such a failure says nothing about the attempt: it must not count toward a lockout.
 * A value the database rejected is no such failure: it is answered with 400, see PersistenceErrorFilter.
 */
export function isServerFailure(error: unknown): boolean {
  if (error instanceof MailNotConfiguredException) return true;
  if (isInvalidInputError(error)) return false;
  return !(error instanceof HttpException) || error.getStatus() >= 500;
}
