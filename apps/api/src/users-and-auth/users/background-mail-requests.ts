import type { Logger } from '@nestjs/common';
import { normalizeEmail } from './accounts/normalize-email';

/**
 * Runs mail requests after they were answered, so neither the answer nor its timing depends on the account. Each
 * service that answers such requests owns one. Requests for one address run one after the other: overlapping ones
 * could deliver the mail with an already replaced link last.
 */
export class BackgroundMailRequests {
  /** The last unfinished request of each address. */
  private readonly running = new Map<string, Promise<void>>();

  constructor(private readonly logger: Logger) {}

  /**
   * Starts the work; a failure is logged without the address the request named. A request does not wait for the returned
   * promise, only work that is in the background itself does.
   */
  start(description: string, email: string, work: () => Promise<void>): Promise<void> {
    const key = normalizeEmail(email);
    const run: Promise<void> = (this.running.get(key) ?? Promise.resolve())
      .then(work)
      .catch((error: unknown) => this.logger.error(`${description} failed`, stackWithoutAddress(error, email)))
      .finally(() => {
        if (this.running.get(key) === run) this.running.delete(key);
      });
    this.running.set(key, run);
    return run;
  }

  /** Resolves once everything started so far has finished (tests; a shutdown does not wait for it). */
  async settled(): Promise<void> {
    await Promise.all(this.running.values());
  }
}

/** The stack of an error for the log. Mail servers like to repeat the recipient in their refusal. */
export function stackWithoutAddress(error: unknown, email: string): string {
  const stack = error instanceof Error ? (error.stack ?? error.message) : String(error);
  const address = email.trim();
  if (!address) return stack;
  return stack.replace(new RegExp(address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[address]');
}
