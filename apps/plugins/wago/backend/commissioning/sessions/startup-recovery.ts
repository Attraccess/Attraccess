import { ConflictException } from '@nestjs/common';

import type { PluginContext } from '@attraccess/plugins-backend-sdk';

import type { WagoCommissioningSession } from './session.entity';

/** Expected contention: the controller is leased or has an unfinished network change. Retried without a warning. */
export class WagoControllerBusyError extends ConflictException {}

/** One piece of startup work that did not finish, and how to try it again. */
export interface WagoStartupFailure {
  retry: () => Promise<void>;
  error: unknown;
}

interface StartupSteps {
  /** One pass over the saved sessions. Throws only when the pass cannot run at all. */
  recover: () => Promise<WagoStartupFailure[]>;
  register: () => void;
  /** Claims from saved discoveries, one after the other; ends early once `stopped` says so. */
  replay: (stopped: () => boolean) => Promise<WagoStartupFailure[]>;
}

const RETRY_MS = 30_000;

/** Runs a task and returns it as a failure to retry when it throws. */
export async function attemptStartupTask(retry: () => Promise<void>): Promise<WagoStartupFailure[]> {
  try {
    await retry();
    return [];
  } catch (error) {
    return [{ retry, error }];
  }
}

/**
 * Runs commissioning startup recovery and retries what failed, one pass at a time, until nothing is left. Also
 * remembers which session rows startup may still change: a retry never touches work begun after startup.
 */
export class WagoStartupRecovery {
  /** Sessions whose interrupted delivery was saved but whose credential is not revoked yet. */
  readonly owedRevocations = new Set<number>();

  private readonly startedAt = new Date().toISOString();
  private readonly written = new Set<string>();
  private running: Promise<unknown> = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private warnedDisabled = false;
  private warnedIncomplete = false;

  constructor(
    private readonly steps: StartupSteps,
    private readonly logger: PluginContext['logger'] | undefined,
  ) {}

  untouched(session: WagoCommissioningSession): boolean {
    return session.updatedAt <= this.startedAt || this.written.has(`${session.id}:${session.updatedAt}`);
  }

  wrote(session: WagoCommissioningSession): void {
    this.written.add(`${session.id}:${session.updatedAt}`);
  }

  /** Resolves once discovery claiming is enabled or has to be retried; the replay of saved discoveries goes on. */
  async start(): Promise<void> {
    const initialised = this.initialise();
    this.running = initialised;
    const failures = await initialised;
    if (failures && !this.stopped) this.running = this.replay(failures);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private async initialise(): Promise<WagoStartupFailure[] | null> {
    try {
      const failures = await this.steps.recover();
      if (this.stopped) return null;
      this.steps.register();
      return failures;
    } catch {
      if (this.stopped) return null;
      if (!this.warnedDisabled)
        this.logger?.warn(
          'WAGO commissioning recovery failed; automatic discovery claim is disabled until a retry succeeds.',
        );
      this.warnedDisabled = true;
      this.schedule(() => void this.start());
      return null;
    }
  }

  private async replay(failures: WagoStartupFailure[]): Promise<void> {
    const replay = () => this.steps.replay(() => this.stopped);
    const replayAll = async () => {
      const failed = await replay();
      if (failed.length) throw failed[0].error;
    };
    try {
      this.settle([...failures, ...(await replay())]);
    } catch (error) {
      this.settle([...failures, { retry: replayAll, error }]);
    }
  }

  private async retry(failures: WagoStartupFailure[]): Promise<void> {
    const remaining: WagoStartupFailure[] = [];
    for (const failure of failures) {
      if (this.stopped) return;
      remaining.push(...(await attemptStartupTask(failure.retry)));
    }
    this.settle(remaining);
  }

  private settle(failures: WagoStartupFailure[]): void {
    if (this.stopped) return;
    const genuine = failures.some(({ error }) => !(error instanceof WagoControllerBusyError));
    if (genuine && !this.warnedIncomplete)
      this.logger?.warn('WAGO commissioning recovery is incomplete for some sessions; it will be retried.');
    // The episode lasts until nothing is left, so a session that is busy in between does not warn again.
    this.warnedIncomplete = failures.length > 0 && (genuine || this.warnedIncomplete);
    if (failures.length) this.schedule(() => (this.running = this.retry(failures)));
  }

  private schedule(pass: () => void): void {
    this.timer = setTimeout(pass, RETRY_MS);
    this.timer.unref?.();
  }
}
