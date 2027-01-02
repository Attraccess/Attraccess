import { ServiceUnavailableException } from '@nestjs/common';
import type { EmailService } from '../../email/email.service';
import { SMTP_CONFIGURATION_INCOMPLETE } from '../../settings/smtp-settings.service';
import { MailNotConfiguredException } from './errors/mailNotConfigured.exception';

const TRANSIENT_TRANSPORT_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ESOCKET',
  'ECONNECTION',
  'EDNS',
]);

const isSmtpNotConfigured = (error: unknown): boolean =>
  error instanceof Error && error.message === 'SMTP configuration not set';

const isSmtpIncomplete = (error: unknown): boolean =>
  error instanceof Error && error.message === SMTP_CONFIGURATION_INCOMPLETE;

/**
 * Maps SMTP configuration and transient transport failures to client-safe errors,
 * while re-throwing every other error unchanged. Extracted from UsersController so
 * the focused user controllers/services can share identical behavior.
 */
export function mapEmailSendError(error: unknown): never {
  if (isSmtpNotConfigured(error) || isSmtpIncomplete(error)) {
    throw new MailNotConfiguredException();
  }

  // nodemailer reports a refused connection as code ESOCKET and keeps the system code in originalCode.
  const { code, originalCode } = (error ?? {}) as { code?: string; originalCode?: string };
  if (
    (code !== undefined && TRANSIENT_TRANSPORT_CODES.has(code)) ||
    (originalCode !== undefined && TRANSIENT_TRANSPORT_CODES.has(originalCode))
  ) {
    throw new ServiceUnavailableException('EmailSendFailed');
  }
  throw error;
}

/** Refuses a request that needs mail while mail is not configured, before anything depends on the account. */
export async function assertMailConfigured(emailService: Pick<EmailService, 'assertSmtpConfigured'>): Promise<void> {
  try {
    await emailService.assertSmtpConfigured();
  } catch (error) {
    throw mapEmailSendError(error);
  }
}

/** Whether mail can be sent. Settings that are missing or incomplete mean "no"; failing to read them is an error. */
export async function isMailConfigured(emailService: Pick<EmailService, 'assertSmtpConfigured'>): Promise<boolean> {
  try {
    await emailService.assertSmtpConfigured();
    return true;
  } catch (error) {
    if (isSmtpNotConfigured(error) || isSmtpIncomplete(error)) return false;
    throw error;
  }
}
