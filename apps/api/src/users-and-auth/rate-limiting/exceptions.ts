import { HttpException, HttpStatus } from '@nestjs/common';

export class TooManyAuthAttemptsException extends HttpException {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message: 'TooManyAuthAttempts',
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * A mailbox already got as many mails as allowed. Same answer as {@link TooManyAuthAttemptsException}, but it says
 * nothing about the sender: `AuthRateLimitInterceptor` must not count it as a failure of the IP or write an
 * `auth.failed` line, which the documented fail2ban filter would turn into a ban.
 */
export class MailboxLimitReachedException extends TooManyAuthAttemptsException {}

export class AccountLockedException extends HttpException {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(
      {
        statusCode: HttpStatus.LOCKED,
        message: 'AccountLocked',
        retryAfterSeconds,
      },
      HttpStatus.LOCKED,
    );
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
