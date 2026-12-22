import { Injectable, Logger } from '@nestjs/common';
import {
  type FixedWindowLimit,
  KeyedFixedWindowLimiter,
  type TakenUnits,
} from '../../common/rate-limiting/keyed-fixed-window-limiter';
import { normalizeEmail } from '../users/accounts/normalize-email';
import { MailboxLimitReachedException, TooManyAuthAttemptsException } from './exceptions';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Requests per sender, successful or not. The first two count per client address, the last per signed-in user. */
const SENDER_LIMITS = {
  /** Password reset, resend verification and change-unverified-email together. */
  linkRequest: { limit: 30, windowMs: 15 * MINUTE_MS },
  registration: { limit: 60, windowMs: HOUR_MS },
  /** Changing the own email address and asking for the account deletion mail together. */
  ownAccount: { limit: 10, windowMs: HOUR_MS },
} satisfies Record<string, FixedWindowLimit>;

/** Mails per mailbox and kind of mail. */
const MAILBOX_LIMITS = {
  passwordResetHourly: { limit: 5, windowMs: HOUR_MS },
  passwordResetDaily: { limit: 10, windowMs: 24 * HOUR_MS },
  verificationHourly: { limit: 5, windowMs: HOUR_MS },
  verificationDaily: { limit: 10, windowMs: 24 * HOUR_MS },
} satisfies Record<string, FixedWindowLimit>;

type MailboxLimitName = keyof typeof MAILBOX_LIMITS;

export type MailSenderLimit = keyof typeof SENDER_LIMITS;
export type MailKind = 'passwordReset' | 'verification';
export type MailboxUnit = TakenUnits<MailboxLimitName>;

const LIMITS_OF_KIND: Record<MailKind, MailboxLimitName[]> = {
  passwordReset: ['passwordResetHourly', 'passwordResetDaily'],
  verification: ['verificationHourly', 'verificationDaily'],
};

/** Limits the mails people can trigger, per sender and per receiving mailbox. State is per process. */
@Injectable()
export class MailRequestLimitService {
  private readonly logger = new Logger(MailRequestLimitService.name);
  private readonly senders = new KeyedFixedWindowLimiter(SENDER_LIMITS);
  private readonly mailboxes = new KeyedFixedWindowLimiter(MAILBOX_LIMITS);

  /** Counts one request of the sender; over the limit it throws 429. */
  countRequest(limit: MailSenderLimit, sender: string): void {
    const result = this.senders.take([{ name: limit, key: sender }]);
    if (result.allowed === false) throw new TooManyAuthAttemptsException(result.retryAfterSeconds);
  }

  /** Counts one mail to the mailbox; over the limit it throws 429. Call it only when a mail is about to be sent. */
  takeMail(kind: MailKind, email: string): MailboxUnit {
    const key = normalizeEmail(email);
    const result = this.mailboxes.take(LIMITS_OF_KIND[kind].map((name) => ({ name, key })));
    if (result.allowed === false) {
      // Without the address, and not through AuthAuditLogger: its lines match the documented fail2ban filter.
      this.logger.warn(`Mail limit of a mailbox reached, no mail sent (kind: ${kind})`);
      throw new MailboxLimitReachedException(result.retryAfterSeconds);
    }
    return result.taken;
  }

  /** Counts one mail like {@link takeMail} and runs `send`; when that fails, the mail does not count. */
  async countMail(kind: MailKind, email: string, send: () => Promise<void>): Promise<void> {
    const unit = this.takeMail(kind, email);
    try {
      await send();
    } catch (error) {
      this.giveBack(unit);
      throw error;
    }
  }

  /** The mail was not sent after all. */
  giveBack(unit: MailboxUnit): void {
    this.mailboxes.giveBack(unit);
  }

  /** The owner of the mailbox used a mail of this kind, so its count starts again. */
  forget(kind: MailKind, email: string): void {
    this.mailboxes.forget(LIMITS_OF_KIND[kind], normalizeEmail(email));
  }
}
