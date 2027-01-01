// A reader waits only a moment for an answer. Slower work goes on, and its outcome is told at the next look.
import type { ReaderUiActionResult } from '@attraccess/plugins-backend-sdk';
import type { Clock } from '../constants';
import { PrinterFailure } from '../control/failure';

/** The host waits 4 s for an answer. */
const ANSWER_BUDGET_MS = 2500;
/** A late outcome is no news any more after this. */
const NOTICE_MS = 10 * 60_000;

export type Outcome = 'sent' | 'done';
/** Known only afterwards where the printer may still be at it: then there is nothing to tell, its state does. */
export type LateOutcome = Outcome | (() => Outcome | null);

/** Who works with which printer at which reader. */
export interface Asker {
  readerId: number;
  userId: number;
}

/** A late outcome belongs to the printer it was sent to, not to whichever tile is opened next. */
const keyOf = ({ readerId, userId }: Asker, printerId: number) => `${readerId}:${userId}:${printerId}`;

export class LateWork {
  budgetMs = ANSWER_BUDGET_MS;
  private readonly outcomes = new Map<string, { key: Outcome; failure?: PrinterFailure; at: number }>();

  constructor(private readonly clock: Clock) {}

  /** What became of slower work, told once. */
  take(asker: Asker, printerId: number): { key: Outcome; failure?: PrinterFailure } | null {
    const key = keyOf(asker, printerId);
    const stored = this.outcomes.get(key);
    this.outcomes.delete(key);
    return stored && this.clock().getTime() - stored.at < NOTICE_MS ? stored : null;
  }

  /** Waits for `work` up to the budget, then answers with `then`, else with `meanwhile`. */
  async within(
    asker: Asker,
    printerId: number,
    work: Promise<void>,
    outcome: LateOutcome,
    then: () => Promise<ReaderUiActionResult>,
    meanwhile: () => ReaderUiActionResult | Promise<ReaderUiActionResult>,
  ): Promise<ReaderUiActionResult> {
    const key = keyOf(asker, printerId);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), this.budgetMs);
    });
    try {
      const result = await Promise.race([work.then(() => 'done' as const), late]);
      if (result === 'done') return then();
    } finally {
      clearTimeout(timer);
    }
    void work.then(
      () => {
        const told = typeof outcome === 'function' ? outcome() : outcome;
        if (told) this.outcomes.set(key, { key: told, at: this.clock().getTime() });
      },
      (error) =>
        this.outcomes.set(key, {
          key: 'done',
          at: this.clock().getTime(),
          failure: error instanceof PrinterFailure ? error : new PrinterFailure('rejected'),
        }),
    );
    return meanwhile();
  }
}
