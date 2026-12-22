import type { Logger } from '@nestjs/common';

/**
 * Runs mail requests after they were answered, so neither the answer nor its timing depends on the account. Each
 * service that answers such requests owns one.
 */
export class BackgroundMailRequests {
  private readonly running = new Set<Promise<void>>();

  constructor(private readonly logger: Logger) {}

  /** Starts the work without waiting for it; a failure is logged without the address the request named. */
  start(description: string, email: string, work: () => Promise<void>): void {
    const run: Promise<void> = work()
      .catch((error: unknown) => this.logger.error(`${description} failed`, stackWithoutAddress(error, email)))
      .finally(() => this.running.delete(run));
    this.running.add(run);
  }

  /** Resolves once everything started so far has finished. */
  async settled(): Promise<void> {
    await Promise.all(this.running);
  }
}

/** The stack of an error for the log. Mail servers like to repeat the recipient in their refusal. */
export function stackWithoutAddress(error: unknown, email: string): string {
  const stack = error instanceof Error ? (error.stack ?? error.message) : String(error);
  const address = email.trim();
  if (!address) return stack;
  return stack.replace(new RegExp(address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[address]');
}
