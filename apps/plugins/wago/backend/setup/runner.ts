/**
 * Runs setups in the background. A lease per address makes sure only one instance runs a setup, lets another one take
 * over after a crash, and keeps a second operation off the controller.
 */
import { randomUUID } from 'node:crypto';
import type { SetupFailure } from '../../shared/setup';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import { setupLock, WagoDeviceOperations } from '../runtime/device-operations';
import type { WagoCommissioningSessionRow, WagoStorage } from '../storage';
import { Attempt } from './attempt';
import { auditSetup, storedPrincipal } from './audit';
import type { CheckServices } from './check';
import { setupError, setupFailure } from './failure';
import type { SetupNotifier } from './notify';
import { setupStep, updateSetup } from './records';

export const LEASE_MS = 60_000;
export const HEARTBEAT_MS = 5_000;
const LIMIT_MS = 2 * 60 * 60_000;

/** Ends a running setup, unless a stop was requested meanwhile: then null. */
async function finishRun(
  storage: WagoStorage,
  id: number,
  patch: Partial<Omit<WagoCommissioningSessionRow, 'id'>>,
): Promise<WagoCommissioningSessionRow | null> {
  const ended = await storage.commissioningSessions.update(
    { id, state: 'running', stopRequestedAt: null },
    { ...patch, updatedAt: new Date().toISOString() },
  );
  return ended ? storage.commissioningSessions.get(id) : null;
}

export class SetupRunner {
  private readonly active = new Map<number, AbortController>();
  private destroyed = false;

  constructor(
    private readonly services: CheckServices,
    private readonly notifier: SetupNotifier,
  ) {}

  private get operations() {
    return new WagoDeviceOperations(this.services.storage.deviceOperations);
  }

  destroy(): void {
    this.destroyed = true;
    for (const controller of this.active.values()) controller.abort();
  }

  /** Ends the running step so that a requested stop takes effect at once. */
  interrupt(id: number): void {
    this.active.get(id)?.abort();
  }

  async resume(): Promise<void> {
    for (const row of await this.services.storage.commissioningSessions.find({ where: { state: 'running' } }))
      this.launch(row.id);
  }

  launch(id: number): void {
    if (this.destroyed || this.active.has(id)) return;
    const abort = new AbortController();
    this.active.set(id, abort);
    void this.drive(id, abort)
      .catch(() => this.services.context.logger.error(`WAGO setup ${id} could not be recorded.`))
      .finally(() => this.active.delete(id));
  }

  private async drive(id: number, abort: AbortController): Promise<void> {
    const { storage } = this.services;
    const row = await storage.commissioningSessions.get(id);
    if (!row || row.state !== 'running') return;
    const lock = setupLock(row.targetHost);
    const owner = randomUUID();
    if (!(await this.operations.acquire(lock, owner, Date.now(), Date.now() + LEASE_MS))) return;
    const stopping = !!row.stopRequestedAt;
    let lost = false;
    const heartbeat = setInterval(() => {
      void (async () => {
        if (!(await this.operations.renew(lock, owner, Date.now() + LEASE_MS))) {
          lost = true;
          abort.abort();
        }
        const current = await storage.commissioningSessions.get(id);
        // A stop another instance accepted ends the running step; the next round takes back the changes.
        if (current?.stopRequestedAt && !stopping) abort.abort();
      })().catch(() => undefined);
    }, HEARTBEAT_MS);
    const guard: CommissioningOperationGuard = {
      signal: abort.signal,
      deadline: Date.now() + LIMIT_MS,
      assertOwned: async () => {
        if (abort.signal.aborted) throw new Error('Setup interrupted');
        await this.operations.assertOwned(lock, owner);
      },
    };
    let restart = false;
    try {
      if (stopping) await this.stopNow(row, guard);
      else await this.run(row, guard);
    } catch (error) {
      // Shutting down or having lost the lease leaves the setup running: it is continued from here or elsewhere. A stop
      // that could not be recorded is tried again with the next round.
      if (this.destroyed || lost || stopping) return;
      if (!(await this.operations.renew(lock, owner, Date.now() + LEASE_MS))) return;
      restart = !(await this.fail(id, error));
    } finally {
      clearInterval(heartbeat);
      await this.operations.release(lock, owner);
      // The next run takes back what was installed; the aborted signal of this one cannot.
      if (restart) setImmediate(() => this.launch(id));
    }
  }

  private async run(row: WagoCommissioningSessionRow, guard: CommissioningOperationGuard) {
    const { storage, context } = this.services;
    const attempt = new Attempt(this.services, row, guard);
    const controllerId = await attempt.execute();
    await guard.assertOwned();
    const done = await finishRun(storage, row.id, {
      state: 'completed',
      managementControllerId: controllerId,
      setupKey: null,
      pairingCode: null,
      failure: null,
    });
    if (!done) throw new Error('Setup interrupted');
    // Earlier attempts and setups of this controller are history.
    await storage.commissioningSessions
      .delete({ hardwareId: done.hardwareId, id: { ne: done.id }, state: { ne: 'running' } })
      .catch(() => context.logger.warn(`WAGO setup ${row.id}: older setup records could not be deleted.`));
    const principal = storedPrincipal(done.initiatingPrincipal);
    await auditSetup(context, principal, done.id, 'setup', 'succeeded');
    if (principal) await this.notifier.done(principal.userId, done);
  }

  /** False when a stop was requested meanwhile, which then decides how the setup ends. */
  private async fail(id: number, error: unknown): Promise<boolean> {
    const { storage, context, wago } = this.services;
    const row = await storage.commissioningSessions.get(id);
    if (!row) return true;
    const failure = setupFailure(error, setupStep(row.progressStep));
    const failed = await finishRun(storage, id, {
      state: 'failed',
      failure: JSON.stringify(failure),
      pairingCode: null,
    });
    if (!failed) return false;
    context.logger.error(
      `WAGO setup ${row.id} failed: step=${failure.step} code=${failure.code} exit=${failure.exitCode ?? '-'} address=${row.targetHost}`,
    );
    if (row.enrollmentId)
      await wago.revokeEnrollmentById(row.enrollmentId).catch(() => {
        context.logger.warn(`WAGO setup ${row.id}: the unused enrollment could not be revoked yet.`);
      });
    const principal = storedPrincipal(failed.initiatingPrincipal);
    await auditSetup(context, principal, row.id, 'setup', 'failed');
    if (principal) await this.notifier.failed(principal.userId, failed);
    return true;
  }

  /** An entry whose MQTT login cannot be revoked yet stays, so that it is not forgotten. */
  private async giveUpEntry(controllerId: number, created: boolean) {
    const { wago, context } = this.services;
    const settled = await wago.releaseRegistration(controllerId);
    if (created && settled) await wago.remove(controllerId);
    if (!settled) context.logger.warn(`WAGO controller ${controllerId}: its MQTT login could not be revoked yet.`);
  }

  /** "Stop setup". A controller that cannot be reached is left as it is; the next setup cleans it up. */
  private async stopNow(row: WagoCommissioningSessionRow, guard: CommissioningOperationGuard) {
    const { storage, context } = this.services;
    const attempt = new Attempt(this.services, row, guard);
    let notUndone: SetupFailure | null = null;
    await attempt.undo().catch((error) => {
      // Interrupted or overtaken, this says nothing about the controller: the next round stops it.
      if (guard.signal.aborted) throw error;
      notUndone = setupFailure(error, setupStep(row.progressStep));
      context.logger.warn(`WAGO setup ${row.id} stopped without cleaning the controller: ${setupError(error).code}`);
    });
    await guard.assertOwned();
    await attempt.revokeEnrollment();
    const controller = await storage.controllers.findOne({ where: { hardwareId: row.hardwareId } });
    // An entry this setup created goes again. One it took over stays, but an erased controller is no longer set up.
    const newer = await storage.commissioningSessions.count({ hardwareId: row.hardwareId, id: { gt: row.id } });
    if (controller && !newer && (row.createdDevice || row.erasedAt))
      await this.giveUpEntry(controller.id, !!row.createdDevice).catch(() => {
        context.logger.warn(`WAGO setup ${row.id}: the controller entry could not be updated.`);
      });
    await guard.assertOwned();
    await updateSetup(storage, row.id, {
      state: 'stopped',
      stopRequestedAt: null,
      pairingCode: null,
      // Why the controller could not be cleaned; the page then says that something may be left on it.
      failure: notUndone && JSON.stringify(notUndone),
      // Kept while the controller may still hold it, so that a new setup can get in and remove it.
      setupKey: notUndone ? row.setupKey : null,
    });
    await auditSetup(context, storedPrincipal(row.initiatingPrincipal), row.id, 'setup_stop', 'succeeded');
  }
}
