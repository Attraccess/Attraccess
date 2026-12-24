import { NotFoundException } from '@nestjs/common';

import type { PluginContext } from '@attraccess/plugins-backend-sdk';

import { WagoControllerBusyError } from '../../controllers/model';
import type { WagoCommissioningSession } from './session.entity';
import { RETRY_MS, settleWithin } from './startup-recovery';

/** The saved texts of a claim that did not finish. Only one whose credential may be delivered needs a person. */
export function markClaimInterrupted(session: WagoCommissioningSession, delivered: boolean): void {
  // A persisted claim may already have reached the device. Do not reinstall or rotate its permanent identity.
  session.state = delivered ? 'claim_interrupted' : 'awaiting_discovery';
  session.progressStep = delivered
    ? 'Claim interrupted; recovery required'
    : 'Claim interrupted; it will be retried automatically';
  session.progressDetail = delivered
    ? 'Permanent credentials may or may not have reached the runtime. Do not retry installation; recover the saved runtime and remove its controller registration before creating a new session.'
    : 'No action is needed. Attraccess repeats the claim automatically until the enrollment credential expires.';
}

/**
 * Appends an event to a session's bounded log. A repeated claim replaces its last failed attempt there: the retries of
 * one enrollment would otherwise push out how the host key was confirmed and how delivery went.
 */
export function appendSessionEvent(auditLog: string, event: string): string {
  const audit = JSON.parse(auditLog) as Array<{ at: string; event: string }>;
  const [started, failed] = audit.slice(-2);
  if (
    event === 'automatic_claim_started' &&
    started?.event === 'automatic_claim_started' &&
    failed?.event === 'automatic_claim_failed'
  )
    audit.splice(-2);
  audit.push({ at: new Date().toISOString(), event });
  return JSON.stringify(audit.slice(-50));
}

/** One claim attempt. False when it failed and is to be repeated; a busy controller throws. */
type ClaimAttempt = () => Promise<boolean>;

/**
 * Repeats automatic claims that did not happen, one per enrollment at a time. The attempt decides on each run whether
 * the claim is still due, so a retry of a replaced or expired enrollment ends by itself.
 */
export class WagoClaimRetries {
  private readonly pending = new Map<number, { timer: NodeJS.Timeout; failed: boolean }>();
  private readonly running = new Map<number, Promise<void>>();
  /** Enrollments whose current episode of failures is logged. */
  private readonly warned = new Set<number>();
  private stopping = false;

  constructor(private readonly logger: PluginContext['logger'] | undefined) {}

  get stopped(): boolean {
    return this.stopping;
  }

  /** Claims now, for an announcement or a saved discovery, unless an attempt is running or a failure is waiting. */
  async offer(enrollmentId: number, hardwareId: string, attempt: ClaimAttempt): Promise<void> {
    if (this.stopping || this.running.has(enrollmentId)) return;
    // A busy controller may be free by now. A claim that failed waits, so announcements cannot repeat it at will.
    if (this.pending.get(enrollmentId)?.failed) return;
    this.cancel(enrollmentId);
    const run = this.run(enrollmentId, hardwareId, attempt);
    this.running.set(enrollmentId, run);
    try {
      await run;
    } finally {
      this.running.delete(enrollmentId);
    }
  }

  async stop(): Promise<void> {
    this.stopping = true;
    for (const id of [...this.pending.keys()]) this.cancel(id);
    await settleWithin(Promise.allSettled(this.running.values()));
  }

  private cancel(enrollmentId: number): void {
    clearTimeout(this.pending.get(enrollmentId)?.timer);
    this.pending.delete(enrollmentId);
  }

  private async run(enrollmentId: number, hardwareId: string, attempt: ClaimAttempt): Promise<void> {
    let failed: boolean;
    try {
      if (await attempt()) return void this.warned.delete(enrollmentId);
      failed = true;
    } catch (error) {
      // The session was deleted in the meantime: nothing is left to claim.
      if (error instanceof NotFoundException) return void this.warned.delete(enrollmentId);
      failed = !(error instanceof WagoControllerBusyError);
    }
    if (this.stopping) return;
    if (failed && !this.warned.has(enrollmentId)) {
      this.warned.add(enrollmentId);
      this.logger?.warn(
        `Could not automatically claim commissioned WAGO controller ${hardwareId}; it will be retried.`,
      );
    }
    const timer = setTimeout(() => {
      this.pending.delete(enrollmentId);
      void this.offer(enrollmentId, hardwareId, attempt);
    }, RETRY_MS);
    timer.unref?.();
    this.pending.set(enrollmentId, { timer, failed });
  }
}
