import { HEADER_AUTHORIZATION } from '@attraccess/matter-contract';
import { bearerToken, tokenMatcher } from '@attraccess/sidecar-transport';
import type { IncomingHttpHeaders } from 'node:http';
import type { Logger } from './logger';

const LOG_INTERVAL_MS = 10_000;

export type AuthFailure = 'missing' | 'malformed' | 'invalid';

/**
 * Checks `Authorization: Bearer <token>` against the current and, while rotating, the previous token. The
 * comparison takes the same time whichever token matches.
 */
export class TokenAuthenticator {
  private readonly matches: (token: string) => boolean;
  private lastLoggedAt = Number.NEGATIVE_INFINITY;
  private suppressed = 0;

  constructor(
    tokens: readonly string[],
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {
    this.matches = tokenMatcher(tokens);
  }

  /** Why the request is refused, or null when it is authenticated. Logs the refusal (rate-limited, never the value). */
  check(headers: IncomingHttpHeaders, remoteAddress?: string): AuthFailure | null {
    const failure = this.evaluate(headers);
    if (failure) this.logFailure(failure, remoteAddress);
    return failure;
  }

  private evaluate(headers: IncomingHttpHeaders): AuthFailure | null {
    const header = headers[HEADER_AUTHORIZATION];
    if (header === undefined) return 'missing';
    const token = bearerToken(header);
    if (token === undefined) return 'malformed';
    return this.matches(token) ? null : 'invalid';
  }

  private logFailure(reason: AuthFailure, remoteAddress?: string): void {
    const at = this.now();
    if (at - this.lastLoggedAt < LOG_INTERVAL_MS) {
      this.suppressed += 1;
      return;
    }
    this.lastLoggedAt = at;
    const suppressed = this.suppressed;
    this.suppressed = 0;
    this.logger('warn', 'authentication failed', {
      reason,
      ...(remoteAddress ? { remoteAddress } : {}),
      ...(suppressed > 0 ? { suppressedSinceLast: suppressed } : {}),
    });
  }
}

export { UNAUTHORIZED_MESSAGE } from '@attraccess/matter-contract';
