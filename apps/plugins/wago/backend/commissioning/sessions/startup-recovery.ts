import { ConflictException, NotFoundException } from '@nestjs/common';

import type { PluginContext } from '@attraccess/plugins-backend-sdk';

import type { WagoCommissioningSession } from './session.entity';

/** Expected contention: the controller is leased or has an unfinished network change. Retried without a warning. */
export class WagoControllerBusyError extends ConflictException {}

/** Startup work. Work made of several parts returns only the parts that failed instead of throwing. */
type StartupTask = () => Promise<WagoStartupFailure[] | void>;

/** One piece of startup work that did not finish, and how to try it again. */
export interface WagoStartupFailure {
  retry: StartupTask;
  error: unknown;
}

interface StartupSteps {
  /** One pass over the saved sessions. Throws only when the pass cannot run at all. */
  recover: () => Promise<WagoStartupFailure[]>;
  register: () => void;
  /** Claims from saved discoveries, one after the other. */
  replay: () => Promise<WagoStartupFailure[]>;
}

export const RETRY_MS = 30_000;
/** An MQTT publish has no time limit of its own, so shutdown must not wait for one longer than this. */
const STOP_MS = 5_000;

/** Waits for work in hand at shutdown, but not without limit. */
export async function settleWithin(work: Promise<unknown>): Promise<void> {
  let limit: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise<void>((resolve) => (limit = setTimeout(resolve, STOP_MS)))]);
  clearTimeout(limit);
}

/** Runs a task and returns it as a failure to retry when it throws. */
export async function attemptStartupTask(retry: StartupTask): Promise<WagoStartupFailure[]> {
  try {
    return (await retry()) || [];
  } catch (error) {
    // The session was deleted in the meantime: nothing is left to do.
    if (error instanceof NotFoundException) return [];
    return [{ retry, error }];
  }
}

/**
 * Runs commissioning startup recovery and retries what failed, one pass at a time, until nothing is left. Also
 * remembers which session rows startup may still change: a retry never touches work begun after startup.
 */
export class WagoStartupRecovery {
  private readonly startedAt = new Date().toISOString();
  /** The version (`updatedAt`) of each session that startup found or wrote itself. */
  private readonly versions = new Map<number, string>();
  private firstPass = true;
  private running: Promise<unknown> = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private stopping = false;
  private warnedDisabled = false;
  private warnedIncomplete = false;

  constructor(
    private readonly steps: StartupSteps,
    private readonly logger: PluginContext['logger'] | undefined,
  ) {}

  /** Every step ends after the session in hand once this is true. */
  get stopped(): boolean {
    return this.stopping;
  }

  /**
   * Remembers a session as startup found it. The first pass takes every row, whatever its timestamp: the clock can be
   * behind the last write after a power cut. A later pass may see rows of work begun meanwhile and leaves those out.
   */
  found({ id, updatedAt }: WagoCommissioningSession): void {
    if (!this.versions.has(id) && (this.firstPass || updatedAt <= this.startedAt)) this.versions.set(id, updatedAt);
  }

  untouched(session: WagoCommissioningSession): boolean {
    return this.versions.get(session.id) === session.updatedAt;
  }

  wrote(session: WagoCommissioningSession): void {
    this.versions.set(session.id, session.updatedAt);
  }

  /** Resolves once discovery claiming is enabled or has to be retried; the replay of saved discoveries goes on. */
  async start(): Promise<void> {
    const initialised = this.initialise();
    this.running = initialised;
    const failures = await initialised;
    if (failures && !this.stopped) this.running = this.replay(failures);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.timer);
    await settleWithin(this.running);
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
    } finally {
      this.firstPass = false;
    }
  }

  private async replay(failures: WagoStartupFailure[]): Promise<void> {
    this.settle([...failures, ...(await attemptStartupTask(this.steps.replay))]);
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
