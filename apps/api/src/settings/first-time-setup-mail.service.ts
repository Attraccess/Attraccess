import { Injectable } from '@nestjs/common';
import { type FixedWindowLimit, KeyedFixedWindowLimiter } from '../common/rate-limiting/keyed-fixed-window-limiter';
import { createTranslator } from '../i18n/translate';
import { TooManyAuthAttemptsException } from '../users-and-auth/rate-limiting/exceptions';
import { normalizeEmail } from '../users-and-auth/users/accounts/normalize-email';
import type { FirstTimeSetupTestEmailDto } from './dto/first-time-setup-test-email.dto';
import type { UpdateSmtpSettingsDto } from './dto/update-smtp-settings.dto';
import * as de from './first-time-setup-test-email.de.json';
import * as en from './first-time-setup-test-email.en.json';
import { SmtpCheckFailedException } from './smtp-failure';
import { SMTP_CHECK_TIMEOUT_MS, SmtpSettingsService } from './smtp-settings.service';

const t = createTranslator({ en, de });

const HOUR_MS = 3_600_000;
/** Saves have a limit of their own, so that tests never use them up. */
const LIMITS = {
  test: { limit: 20, windowMs: HOUR_MS },
  recipient: { limit: 5, windowMs: HOUR_MS },
  save: { limit: 30, windowMs: HOUR_MS },
} satisfies Record<string, FixedWindowLimit>;
/** Nobody is signed in during the setup: all callers count together. */
const ALL_CALLERS = 'all';
const LONGEST_TEST_SECONDS = Math.ceil(SMTP_CHECK_TIMEOUT_MS / 1000);

/** The mails the first-time setup sends without a sign-in, and how many of them. State is per process. */
@Injectable()
export class FirstTimeSetupMailService {
  private readonly limiter = new KeyedFixedWindowLimiter(LIMITS);
  private isTesting = false;

  constructor(private readonly smtpSettings: SmtpSettingsService) {}

  /** Counts one save of the mail settings, failed ones too, and returns what to store. Over the limit it throws 429. */
  async prepareSave(smtp: UpdateSmtpSettingsDto): Promise<UpdateSmtpSettingsDto> {
    this.count([{ name: 'save', key: ALL_CALLERS }]);
    return this.smtpSettings.withoutSignInOfOtherHost(smtp);
  }

  /** Sends the test email and stores nothing. Throws 429 over the limit or while another test runs. */
  async sendTest({ smtp, recipient, language }: FirstTimeSetupTestEmailDto): Promise<void> {
    if (this.isTesting) throw new TooManyAuthAttemptsException(LONGEST_TEST_SECONDS);
    this.count([
      { name: 'test', key: ALL_CALLERS },
      { name: 'recipient', key: normalizeEmail(recipient) },
    ]);
    this.isTesting = true;
    try {
      await this.smtpSettings.sendCheckMail(await this.smtpSettings.withoutSignInOfOtherHost(smtp), {
        to: { name: '', address: recipient },
        subject: t(language, 'subject'),
        text: t(language, 'text'),
      });
    } catch (error) {
      if (!(error instanceof SmtpCheckFailedException)) throw error;
      // The original message can hold the answer of the mail server, which stays in the log.
      throw new SmtpCheckFailedException(error.code, 'The test email could not be sent');
    } finally {
      this.isTesting = false;
    }
  }

  private count(units: Parameters<KeyedFixedWindowLimiter<keyof typeof LIMITS>['take']>[0]): void {
    const result = this.limiter.take(units);
    if (result.allowed === false) throw new TooManyAuthAttemptsException(result.retryAfterSeconds);
  }
}
