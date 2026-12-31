/** One operation at a time on a controller: removal and credential changes, next to runtime updates and setups. */
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { noManagedAccessFailure } from '../runtime/decommission-failure';
import { WagoDeviceOperations } from '../runtime/device-operations';
import { WagoManagedRuntimeService } from '../runtime/managed/service';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import { openWagoStorage } from '../storage';
import { WagoControllerBusyError, type WagoRemovalOptions } from './model';
import { WagoService } from './service';

const LIMIT_MS = 20 * 60_000;

@Injectable()
export class WagoDeviceLock {
  constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoManagedRuntimeService) private readonly managed: WagoManagedRuntimeService,
  ) {}

  private async load(controllerId: number) {
    const storage = openWagoStorage(this.context);
    const controller = await storage.controllers.get(controllerId);
    if (!controller) throw new NotFoundException('controller not found');
    const setups = await storage.commissioningSessions.find({
      where: { hardwareId: controller.hardwareId },
      orderBy: [{ field: 'id', direction: 'desc' }],
    });
    const access = await storage.managedAccess.findOne({
      where: { controllerId },
      orderBy: [{ field: 'sessionId', direction: 'desc' }],
    });
    return { storage, controller, setups, fingerprint: access?.fingerprint ?? setups[0]?.hostKeyFingerprint };
  }

  private async locked<T>(
    fingerprint: string | undefined,
    work: (guard: CommissioningOperationGuard) => Promise<T>,
  ): Promise<T> {
    const operations = new WagoDeviceOperations(openWagoStorage(this.context).deviceOperations);
    const owner = randomUUID();
    const abort = new AbortController();
    const deadline = Date.now() + LIMIT_MS;
    if (fingerprint && !(await operations.acquire(fingerprint, owner, Date.now(), deadline + 60_000)))
      throw new WagoControllerBusyError('Another controller operation is active. Retry after it finishes.');
    const guard: CommissioningOperationGuard = {
      deadline,
      signal: abort.signal,
      assertOwned: async () => {
        if (abort.signal.aborted || Date.now() > deadline) throw new ConflictException('Controller operation ended');
        if (fingerprint) await operations.assertOwned(fingerprint, owner);
      },
    };
    try {
      return await work(guard);
    } finally {
      abort.abort();
      if (fingerprint) await operations.release(fingerprint, owner);
    }
  }

  async operate<T>(controllerId: number, work: (guard: CommissioningOperationGuard) => Promise<T>): Promise<T> {
    const { setups, fingerprint } = await this.load(controllerId);
    if (setups.some((setup) => setup.state === 'running'))
      throw new WagoControllerBusyError('This controller is being set up. Retry after the setup finishes.');
    // Without a pinned device there is nothing that keeps a second operation off it.
    if (!fingerprint)
      throw new WagoControllerBusyError(
        'This controller has no setup record, so this cannot be done. Set the controller up again.',
      );
    return this.locked(fingerprint, work);
  }

  /**
   * Removes a controller. Unless forced, a claimed controller is first reset on the device (see `decommission`), and
   * its setup records and kept access go with it.
   */
  async remove(
    controllerId: number,
    remove: (assertOwned: () => Promise<void>, options: WagoRemovalOptions) => Promise<string>,
    force: boolean,
    options: WagoRemovalOptions,
  ): Promise<void> {
    const { storage, controller, setups, fingerprint } = await this.load(controllerId);
    if (setups.some((setup) => setup.state === 'running'))
      throw new WagoControllerBusyError('This controller is being set up. Stop the setup first.');
    const decommission = !force && controller.trustState === 'claimed';
    if (decommission && !setups.length) throw noManagedAccessFailure();
    await this.locked(fingerprint, async (guard) => {
      await this.managed.assertRemovable(controllerId);
      // Before the device is reset: a removal that cannot finish on the broker side must not leave a reset CC100.
      await this.wago.assertRemovableWithoutManualRevocation(controllerId, options);
      if (decommission) await this.managed.decommission(controllerId, guard);
      await remove(guard.assertOwned, options);
      await this.managed.retire(controllerId);
      for (const setup of setups) {
        if (setup.enrollmentId) await this.wago.revokeEnrollmentById(setup.enrollmentId, guard.assertOwned, options);
        await storage.commissioningSessions.delete({ id: setup.id });
      }
      if (decommission) await this.managed.forgetAccess(controllerId);
    });
  }
}
