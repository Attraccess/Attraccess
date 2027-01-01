// A reader waits only a moment for an answer. Slower work goes on, and a failure is told at the next look.
import type { ReaderUiActionResult } from '@attraccess/plugins-backend-sdk';
import type { Clock } from '../constants';
import { PrinterFailure } from '../control/failure';

/** The host waits 4 s for an answer. */
const ANSWER_BUDGET_MS = 2500;
/** A late failure is no news any more after this. */
const NOTICE_MS = 10 * 60_000;

/** Who works with which printer at which reader. */
export interface Asker {
  readerId: number;
  userId: number;
}

/** A late failure belongs to the printer it was sent to, not to whichever tile is opened next. */
const keyOf = ({ readerId, userId }: Asker, printerId: number) => `${readerId}:${userId}:${printerId}`;

export class LateWork {
  budgetMs = ANSWER_BUDGET_MS;
  private readonly failures = new Map<string, { failure: PrinterFailure; at: number }>();

  constructor(private readonly clock: Clock) {}

  /** Why slower work failed, told once. */
  take(asker: Asker, printerId: number): PrinterFailure | null {
    const key = keyOf(asker, printerId);
    const stored = this.failures.get(key);
    this.failures.delete(key);
    return stored && this.clock().getTime() - stored.at < NOTICE_MS ? stored.failure : null;
  }

  /** Waits for `work` up to the budget, then answers with what `show` says by then. */
  async within(
    asker: Asker,
    printerId: number,
    work: Promise<void>,
    show: () => Promise<ReaderUiActionResult>,
  ): Promise<ReaderUiActionResult> {
    const key = keyOf(asker, printerId);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), this.budgetMs);
    });
    try {
      const result = await Promise.race([work.then(() => 'done' as const), late]);
      if (result === 'done') return show();
    } finally {
      clearTimeout(timer);
    }
    void work.then(
      () => this.failures.delete(key),
      (error) =>
        this.failures.set(key, {
          at: this.clock().getTime(),
          failure: error instanceof PrinterFailure ? error : new PrinterFailure('rejected'),
        }),
    );
    return show();
  }
}
