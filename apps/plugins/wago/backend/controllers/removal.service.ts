/**
 * Removing a controller: takes the runtime off it, gives it back with the factory login, revokes its MQTT logins and
 * deletes its records. A login that cannot be revoked never blocks the removal; it is named instead.
 */
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import type { ControllerRemoval } from '../../shared/management';
import { FACTORY_PASSWORD, loginAccepted, WagoAccessService } from '../access/access';
import { BUSY, setupLock, withControllerLock, type ControllerLock } from '../runtime/device-operations';
import { resetScript } from '../setup/scripts';
import { runScript, type SshTarget } from '../ssh/session';
import { openWagoStorage, type WagoCommissioningSessionRow, type WagoManagedAccessRow } from '../storage';
import { WagoControllerBusyError } from './model';
import { controllerMqttIdentity } from './removal';
import { WagoService } from './service';

const LIMIT_MS = 20 * 60_000;
const SETUP_RUNNING = 'This controller is being set up. Stop the setup first.';

const failure = (step: string) =>
  new ConflictException(
    `Removal stopped while ${step}. The controller is still registered. Retry the removal, or use Force delete (the CC100 may then need a factory reset).`,
  );

@Injectable()
export class WagoRemovalService {
  /** Waits between two tries while the controller's SSH service restarts. */
  retryEveryMs = 5_000;

  constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoAccessService) private readonly access: WagoAccessService,
  ) {}

  /** Unless forced, a claimed controller is first given back on the device. */
  async remove(controllerId: number, force: boolean): Promise<ControllerRemoval> {
    const storage = openWagoStorage(this.context);
    const controller = await storage.controllers.get(controllerId);
    if (!controller) throw new NotFoundException('controller not found');
    const setups = await storage.commissioningSessions.find({
      where: { hardwareId: controller.hardwareId },
      orderBy: [{ field: 'id', direction: 'desc' }],
    });
    if (setups.some((setup) => setup.state === 'running')) throw new WagoControllerBusyError(SETUP_RUNNING);
    const access = await this.access.latest(controllerId);
    const decommission = !force && controller.trustState === 'claimed';
    if (decommission && !access)
      throw new ConflictException(
        'Attraccess has no access to this controller, so it cannot clean it up. Use Force delete; the CC100 may then need a factory reset before it is set up again.',
      );
    const host = access?.host ?? setups[0]?.targetHost;
    const fingerprint = access?.fingerprint ?? setups[0]?.hostKeyFingerprint;
    const result = await withControllerLock(
      storage.deviceOperations,
      { keys: [...(host ? [setupLock(host)] : []), ...(fingerprint ? [fingerprint] : [])], limitMs: LIMIT_MS },
      async (lock) => {
        // A setup may have started before the lock was taken.
        if (await storage.commissioningSessions.count({ hardwareId: controller.hardwareId, state: 'running' }))
          throw new WagoControllerBusyError(SETUP_RUNNING);
        // A stopped setup may have left an MQTT login it could not revoke then.
        if (controller.trustState !== 'claimed') await this.wago.releaseRegistration(controllerId, lock.assertOwned);
        if (decommission) await this.giveBack(access as WagoManagedAccessRow, lock);
        const retired = await storage.mqttCredentialRetirements.find({ where: { controllerId } });
        const left = await this.wago.remove(controllerId, lock.assertOwned);
        const leftover = new Set([...left, ...retired.map((row) => row.mqttServerId)]);
        // The controller is gone: a record that cannot be deleted must not report the removal as failed.
        await this.forget(controllerId, setups, decommission, lock).catch(() => {
          this.context.logger.warn(`WAGO controller ${controllerId}: old records could not be deleted.`);
        });
        const username = controllerMqttIdentity(controller.hardwareId);
        return {
          leftoverLogins: await Promise.all(
            [...leftover].map(async (id) => ({
              server: (await this.context.getMqttServerConfig(id).catch(() => null))?.name ?? `#${id}`,
              username,
            })),
          ),
        };
      },
    );
    if (result === BUSY)
      throw new WagoControllerBusyError('Another controller operation is active. Retry after it finishes.');
    return result;
  }

  private async forget(
    controllerId: number,
    setups: WagoCommissioningSessionRow[],
    givenBack: boolean,
    lock: ControllerLock,
  ) {
    const storage = openWagoStorage(this.context);
    for (const setup of setups) {
      if (setup.enrollmentId)
        await this.wago.revokeEnrollmentById(setup.enrollmentId, lock.assertOwned).catch(() => {
          this.context.logger.warn(`WAGO setup ${setup.id}: the unused enrollment could not be revoked.`);
        });
      await storage.commissioningSessions.delete({ id: setup.id });
    }
    // A controller that was not given back still has Attraccess's key and no password login: a new setup needs both.
    if (givenBack) await storage.managedAccess.delete({ controllerId });
    else await storage.managedAccess.update({ controllerId }, { controllerId: null });
    await storage.controllerChanges.delete({ controllerId });
    await storage.mqttCredentialRetirements.delete({ controllerId });
  }

  /** Takes the runtime off, restores the factory login and proves that it works. Safe to run again. */
  private async giveBack(access: WagoManagedAccessRow, lock: ControllerLock): Promise<void> {
    const factory: SshTarget = {
      host: access.host,
      fingerprint: access.fingerprint,
      user: 'root',
      auth: { password: FACTORY_PASSWORD },
    };
    // A removal that stopped after its last step finds the factory login and nothing left to do.
    const login = await this.access.open(access, access.host, lock.signal).catch(() => {
      throw failure('connecting to the controller');
    });
    const target = login ?? ((await loginAccepted(factory, lock.signal).catch(() => false)) ? factory : null);
    if (!target) throw failure('logging in to the controller');
    await lock.assertOwned();
    await runScript(target, resetScript({ release: true }), { timeoutMs: 12 * 60_000, signal: lock.signal }).catch(
      () => {
        throw failure('removing the runtime and the access of Attraccess');
      },
    );
    for (let tries = 0; ; tries++) {
      await lock.assertOwned();
      if (await loginAccepted(factory, lock.signal).catch(() => false)) return;
      if (tries >= 36) throw failure('verifying the removal');
      await new Promise((resolve) => setTimeout(resolve, this.retryEveryMs));
    }
  }
}
