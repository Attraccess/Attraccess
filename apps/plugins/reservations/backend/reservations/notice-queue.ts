import type { Logger } from '@nestjs/common';

/** How many "booking removed" notices a bulk cancellation sends in parallel (keeps SMTP load modest). */
export const BULK_NOTICE_CONCURRENCY = 4;
/** How long shutdown waits for background notifications still in flight. */
const SHUTDOWN_FLUSH_MS = 10_000;

/** Sends notifications in the background: never awaited by a request, never rejects, flushed at shutdown. */
export class NoticeQueue {
  private readonly pending = new Set<Promise<void>>();

  constructor(private readonly logger: Logger) {}

  private async deliver(label: string, send: () => Promise<void> | void): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.warn(`notifier ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private track(task: Promise<void>): void {
    this.pending.add(task);
    void task.finally(() => this.pending.delete(task));
  }

  /** Fire-and-forget: errors are logged. */
  send(label: string, send: () => Promise<void> | void): void {
    this.track(this.deliver(label, send));
  }

  /** Background notices for many items, at most BULK_NOTICE_CONCURRENCY at a time. */
  sendEach<T>(label: string, items: T[], send: (item: T) => Promise<void> | void): void {
    if (items.length === 0) return;
    const queue = [...items];
    const worker = async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
        const current = item;
        await this.deliver(label, () => send(current));
      }
    };
    const workers = Array.from({ length: Math.min(BULK_NOTICE_CONCURRENCY, queue.length) }, worker);
    this.track(Promise.all(workers).then(() => undefined));
  }

  /** Resolves once everything sent so far has settled. */
  async flush(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  /** `flush` with an upper bound, so a hanging mail server cannot hold up the shutdown. */
  async flushBounded(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SHUTDOWN_FLUSH_MS);
      timer.unref();
    });
    await Promise.race([this.flush(), limit]);
    clearTimeout(timer);
  }
}
