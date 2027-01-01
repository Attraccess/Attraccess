import { ConflictException } from '@nestjs/common';

import { type PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';

import { WagoController } from '../../controllers/entity';

import { LiveHeartbeat } from './contracts';

import { RuntimeUpdateError, type RuntimeUpdateRecord } from '../update/coordinator';

import { isSwitchingOver, requiredRuntimeImage } from '../update/switch-over';

import { WagoManagedRuntimeAccess } from './access';

export abstract class WagoManagedRuntimeReconciliation extends WagoManagedRuntimeAccess {
  /** Counts the update coordinator's saves per controller, so a policy refresh never applies an older read. */
  private readonly switchOverSaves = new Map<number, number>();

  /** The update coordinator saved a record; its phase decides whether commands wait for the switch-over. */
  protected applySavedSwitchOver(controllerId: number, switching: boolean) {
    this.switchOverSaves.set(controllerId, (this.switchOverSaves.get(controllerId) ?? 0) + 1);
    this.wago.setRuntimeSwitchOver?.(controllerId, switching);
  }

  protected async securityAudit(
    id: number,
    action: 'root_recovery' | 'security_apply' | 'security_recover',
    principal: PluginAuditPrincipal,
    operationId: string,
    outcome: 'attempted' | 'succeeded' | 'failed',
  ) {
    const receipt = await this.context.audit.record({
      action: `wago.commissioning.${action}`,
      operationId,
      principal,
      outcome,
      subject: { type: 'wago.commissioning', id },
      details: {},
    });
    if (receipt.status !== 'recorded')
      throw new ConflictException('Durable audit is required for managed SSH recovery and transitions');
  }

  /**
   * Whether this server manages the controller: its newest access is secured and still matches it. Updates and command
   * confirmation only run for such a controller; a setup finishes securing it.
   */
  protected async isManaged(controller: WagoController): Promise<boolean> {
    const access = await this.latestAccess(controller.id);
    if (access?.state !== 'managed') return false;
    try {
      if (this.credentials(access).hardwareId === controller.hardwareId) return true;
    } catch {
      /* An unreadable envelope needs recovery, like one of another controller. */
    }
    await this.setActiveState(access.sessionId, 'recovery_required');
    return false;
  }

  protected async scan() {
    // Stable pages and fixed-size batches; no unbounded work queue or controller fanout.
    for (let skip = 0; !this.destroyed; skip += 50) {
      const controllers = await this.controllers.find({
        where: { trustState: 'claimed' },
        orderBy: [{ field: 'id', direction: 'asc' }],
        offset: skip,
        limit: 50,
      });
      for (let index = 0; index < controllers.length && !this.destroyed; index += 2)
        await Promise.all(
          controllers.slice(index, index + 2).map(async (controller) => {
            try {
              await this.assertNetworkSettled(controller.id);
              if (this.heartbeats.has(controller.id)) await this.refreshRuntimePolicy(controller.id);
              if (!(await this.isManaged(controller))) return;
              this.verifyingControllers.add(controller.id);
              const heartbeat = this.heartbeats.get(controller.id);
              await this.coordinator.reconcile(controller.id, false, heartbeat?.imageId, heartbeat?.runtimeVersion);
              this.reconciliationFailures.delete(controller.id);
            } catch (error) {
              this.reconciliationFailures.set(
                controller.id,
                error instanceof RuntimeUpdateError ? error.failure : 'interrupted',
              );
              this.context.logger.warn(`CC100 ${controller.id} managed reconciliation is deferred.`);
            } finally {
              this.verifyingControllers.delete(controller.id);
            }
          }),
        );
      if (controllers.length < 50) break;
    }
  }

  protected async reconcileConnection(id: number): Promise<void> {
    await this.assertNetworkSettled(id);
    const heartbeat = await this.refreshRuntimePolicy(id);
    if (!heartbeat) return;
    const controller = await this.controllers.findOne({ where: { id, trustState: 'claimed' } });
    if (controller && (await this.isManaged(controller)))
      await this.coordinator.reconcile(id, true, heartbeat.imageId, heartbeat.runtimeVersion);
  }

  protected async refreshRuntimePolicy(id: number): Promise<LiveHeartbeat | undefined> {
    await this.assertNetworkSettled(id);
    const heartbeat = this.heartbeats.get(id);
    if (!heartbeat || this.destroyed) return;
    const access = await this.latestAccess(id);
    // A setup still securing this controller needs a ready runtime. Confirm its running image, but keep
    // commands blocked until management is complete.
    const enrolling = access?.state === 'verified' || access?.state === 'recovery_required';
    const saves = this.switchOverSaves.get(id);
    const row = await this.updates.get(id);
    const update = row?.metadata ? (JSON.parse(row.metadata) as RuntimeUpdateRecord) : null;
    // A coordinator save that finished while this read was in flight already set the flag from a newer record; setting
    // it from this read could block commands again after the update became current.
    if (this.switchOverSaves.get(id) === saves) this.wago.setRuntimeSwitchOver?.(id, isSwitchingOver(update));
    // The running runtime is confirmed unless an update has reached its switch-over, so it keeps working (and the
    // confirmation needs no runtime artifact) while a new one is prepared and transferred.
    await this.wago.setRuntimePolicy?.(
      id,
      (!enrolling && requiredRuntimeImage(update)) || heartbeat.imageId,
      heartbeat.imageId,
      heartbeat.runtimePolicyToken,
    );
    if (enrolling) this.wago.blockRuntime?.(id);
    this.reconciliationFailures.delete(id);
    return heartbeat;
  }

  protected wake() {
    if (this.destroyed || this.scanning || !this.coordinator || Date.now() < this.nextScanAt) return;
    this.nextScanAt = Date.now() + 30_000;
    this.scanning = true;
    void this.scan()
      .catch(() => this.context.logger.warn('Managed CC100 reconciliation requires attention.'))
      .finally(() => {
        this.scanning = false;
      });
  }
}
