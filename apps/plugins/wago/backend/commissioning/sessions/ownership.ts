import { WagoControllerBusyError, type WagoRemovalOptions } from '../../controllers/model';
import { AUTOMATIC_CLAIM_FAILED } from '../../../shared/commissioning';
import { auditCommissioning, commissioningPrincipal, CommissioningPrincipal } from '../audit';

import { ConflictException, NotFoundException } from '@nestjs/common';

import { openWagoStorage } from '../../storage';
import { isActiveEnrollment } from '../../controllers/enrollment.entity';

import { type CommissioningOperationGuard } from '../../runtime/operation-guard';

import { CommissioningSessionResponse } from '../model';

import { WagoCommissioningRecovery } from '../delivery/recovery';

import { noManagedAccessFailure } from '../../runtime/decommission-failure';

type AnnouncedController = {
  id: number;
  hardwareId: string;
  mqttServerId: number | null;
  enrollmentId: number | null;
};

export abstract class WagoCommissioningOwnership extends WagoCommissioningRecovery {
  async claimDiscovered(controller: AnnouncedController): Promise<void> {
    const { enrollmentId, mqttServerId, hardwareId } = controller;
    if (!mqttServerId || !enrollmentId) return;
    await this.claimRetries.offer(enrollmentId, hardwareId, () => this.attemptClaim(controller));
  }

  /** False when the claim failed and is to be repeated. Never queues behind an operation: that throws as busy. */
  private async attemptClaim(controller: AnnouncedController): Promise<boolean> {
    const session = await this.sessions.findOne({
      where: {
        hardwareId: controller.hardwareId,
        mqttServerId: controller.mqttServerId,
        enrollmentId: controller.enrollmentId,
      },
    });
    // Before taking the controller: a claim that is no longer due must not keep waiting for it.
    if (!session || (session.state !== 'awaiting_claim' && !(await this.claimDue(controller)))) return true;

    return this.withControllerLock(
      session.id,
      async () => {
        if (this.deliveryLocks.has(session.id) || this.wago.isClaimLocked(controller.id))
          throw new WagoControllerBusyError('Another controller operation is active. Retry after it finishes.');
        return this.withDeliveryLock(session.id, () => this.claimWhileLocked(session.id, controller));
      },
      { wait: false },
    );
  }

  /** Whether the announced controller still waits for this enrollment and its credential is still usable. */
  private async claimDue(announced: AnnouncedController): Promise<boolean> {
    const storage = openWagoStorage(this.context);
    const controller = await storage.controllers.get(announced.id);
    if (
      controller?.trustState !== 'untrusted' ||
      controller.enrollmentId !== announced.enrollmentId ||
      controller.mqttServerId !== announced.mqttServerId
    )
      return false;
    const enrollment = await storage.enrollments.get(announced.enrollmentId);
    return !!enrollment && isActiveEnrollment(enrollment);
  }

  private async claimWhileLocked(sessionId: number, controller: AnnouncedController): Promise<boolean> {
    const current = await this.sessions.get(sessionId);
    if (
      !current ||
      current.hardwareId !== controller.hardwareId ||
      current.mqttServerId !== controller.mqttServerId ||
      current.enrollmentId !== controller.enrollmentId
    )
      return true;
    // An earlier attempt could not save how it ended, for example because the database was unavailable.
    if (current.state === 'awaiting_claim') await this.settleInterruptedClaim(current, 'interrupted_claim_reconciled');
    if (
      current.state !== 'awaiting_discovery' ||
      !current.controllerName ||
      !current.pairingCode ||
      !(await this.claimDue(controller)) ||
      this.claimRetries.stopped
    )
      return true;

    let pairingCode: string;
    try {
      pairingCode = this.decryptVerifier(current);
    } catch {
      await this.invalidateVerifier(current);
      return true;
    }
    const waiting = { ...current };
    current.state = 'awaiting_claim';
    current.failureReason = null;
    current.progressPercent = 100;
    current.progressStep = 'Claiming controller';
    current.progressDetail = 'Applying permanent credentials and the reserved controller name.';
    await this.save(current, 'automatic_claim_started');
    try {
      let principal: CommissioningPrincipal | null = null;
      try {
        const saved = JSON.parse(current.initiatingPrincipal ?? 'null');
        if (saved)
          principal = commissioningPrincipal({
            user: {
              id: saved.userId,
              authenticationMethod: saved.authenticationMethod,
              apiTokenId: saved.apiTokenId,
            },
          } as never);
      } catch {
        /* Legacy sessions never invent an initiating actor. */
      }
      await this.operationContext.getStore()?.assertOwned();
      await this.managedRuntime?.bind(current.id, controller.id);
      // The variant delivery read from the controller decides its terminals in the editor and the front panel. A
      // failed write fails the claim instead of leaving the controller looking like a 751-9301.
      if (current.controllerModel)
        await openWagoStorage(this.context).controllers.update(
          { id: controller.id },
          { controllerModel: current.controllerModel },
        );
      await auditCommissioning(this.context, principal, controller.id, 'claim', () =>
        this.wago.claim(
          controller.id,
          current.controllerName,
          pairingCode,
          current.mqttServerId,
          this.operationContext.getStore()?.assertOwned,
          undefined,
          { automatic: true },
        ),
      );
      current.state = 'awaiting_verification';
      current.pairingCode = null;
      current.failureReason = null;
      current.progressStep = 'Verifying commissioned controller';
      current.progressDetail =
        'Claim sent. Permanent connection, credential revocation, configuration and management hardening still require verification.';
      await this.save(current, 'automatic_claim_completed');
    } catch (error) {
      if (error instanceof WagoControllerBusyError) {
        // A manual claim began after the check above. This one did nothing, so the session waits as before.
        const { state, failureReason, progressPercent, progressStep, progressDetail } = waiting;
        Object.assign(current, { state, failureReason, progressPercent, progressStep, progressDetail });
        await this.save(current, 'automatic_claim_postponed');
        throw error;
      }
      current.failureReason = AUTOMATIC_CLAIM_FAILED;
      return this.settleInterruptedClaim(current, 'automatic_claim_failed');
    }
    await this.retireSupersededSessions(current.hardwareId, current.id).catch(() =>
      this.context.logger?.warn('Could not retire superseded WAGO commissioning sessions.'),
    );
    return true;
  }

  /**
   * Removes a controller. A claimed one is decommissioned first: the CC100 gets its factory root password and bootstrap
   * SSH back, and nothing is deleted here unless that succeeded. `force` deletes the registration without touching the
   * device and keeps the recovery credentials. The HTTP audit wrapper belongs around remove(), so it is audited once.
   */
  async removeControllerSafely(
    id: number,
    remove: (assertOwned: () => Promise<void>, options: WagoRemovalOptions) => Promise<string>,
    force = false,
    options: WagoRemovalOptions = {},
  ): Promise<void> {
    const controller = await openWagoStorage(this.context).controllers.get(id);
    if (!controller) throw new NotFoundException('controller not found');
    const sessions = await this.sessions.find({
      where: { hardwareId: controller.hardwareId },
      orderBy: [{ field: 'id', direction: 'desc' }],
    });
    // Only a claimed controller carries our credentials and management access.
    const decommission = !force && controller.trustState === 'claimed';
    if (!sessions.length) {
      if (decommission) throw noManagedAccessFailure();
      // remove() checks for broker credentials that need manual revocation before it revokes or deletes anything.
      await remove(async () => undefined, options);
      return;
    }
    await this.withControllerLock(sessions[0].id, async () => {
      const guard = this.operationContext.getStore();
      if (!guard) throw new ConflictException('Controller operation ownership is unavailable.');
      const assertOwned = guard.assertOwned;
      await assertOwned();
      await this.managedRuntime?.assertRemovable(id);
      // Before the device is reset: a removal that cannot finish on the broker side must not leave a reset CC100.
      await this.wago.assertRemovableWithoutManualRevocation(id, options);
      if (decommission) {
        if (!this.managedRuntime) throw noManagedAccessFailure();
        await this.managedRuntime.decommission(id, guard);
      }
      const hardwareId = await remove(assertOwned, options);
      await this.managedRuntime?.retire(id);
      for (const candidate of await this.sessions.find({ where: { hardwareId } })) {
        await this.withDeliveryLock(candidate.id, async () => {
          const session = await this.sessions.get(candidate.id);
          if (!session) return;
          await this.revokeSessionEnrollment(session, options);
          if (session.managementControllerId) {
            const security = await this.management.status(session.managementControllerId);
            if (!security || (!security.recoveryRequired && !['key_enrolled', 'hardened'].includes(security.state)))
              session.managementControllerId = null;
          }
          // The verified cleanup removed everything these journals and credentials refer to, except a management key
          // on a non-root account: that session stays so the key can still be recovered and removed.
          if (decommission && !session.managementControllerId) {
            await assertOwned();
            await this.sessions.delete({ id: session.id });
            return;
          }
          if (
            session.deliveryToken ||
            session.dockerProvisionToken ||
            session.managementControllerId ||
            (await this.managedRuntime?.hasAccess(session.id))
          ) {
            session.state = 'revoked';
            session.pairingCode = null;
            session.progressStep = 'Controller registration removed';
            session.progressDetail = decommission
              ? 'Controller cleaned up. The SSH management key on its non-root account remains; recover the saved management access to remove it.'
              : 'Credentials revoked. Retained runtime, Docker and management recovery remain available; removal did not uninstall the controller runtime.';
            await this.save(session, 'controller_removed_recovery_retained');
          } else {
            await assertOwned();
            await this.sessions.delete({ id: session.id });
          }
        });
      }
      if (decommission) await this.managedRuntime?.forgetAccess(id);
    });
  }

  async operateControllerSafely<T>(
    id: number,
    operation: (assertOwned: () => Promise<void>, guard: CommissioningOperationGuard) => Promise<T>,
    requireCommissioningSession = false,
  ): Promise<T> {
    const controller = await openWagoStorage(this.context).controllers.get(id);
    if (!controller) throw new NotFoundException('controller not found');
    const sessions = await this.sessions.find({
      where: { hardwareId: controller.hardwareId },
      orderBy: [{ field: 'id', direction: 'desc' }],
    });
    if (!sessions.length) {
      if (requireCommissioningSession)
        throw new ConflictException('A commissioning session must remain pinned while rotating credentials.');
      const controller = new AbortController();
      const guard = {
        assertOwned: async () => {
          if (controller.signal.aborted) throw new ConflictException('Controller operation ended');
        },
        signal: controller.signal,
        deadline: Date.now() + 60_000,
      };
      try {
        return await operation(guard.assertOwned, guard);
      } finally {
        controller.abort();
      }
    }
    return this.withControllerLock(sessions[0].id, async () => {
      const guard = this.operationContext.getStore();
      if (!guard) throw new ConflictException('Controller operation ownership is unavailable.');
      await guard.assertOwned();
      return operation(guard.assertOwned, guard);
    });
  }

  async removeByHardwareId(hardwareId: string): Promise<void> {
    const sessions = await this.sessions.find({ where: { hardwareId } });
    await Promise.all(sessions.map((session) => this.remove(session.id)));
  }

  async remove(id: number): Promise<void> {
    await this.withControllerLock(id, () =>
      this.withDeliveryLock(id, async () => {
        const session = await this.sessions.get(id);
        if (!session) throw new NotFoundException('commissioning session not found');
        if (session.deliveryToken)
          throw new ConflictException('Clean up the retained runtime installation before deleting this session.');
        if (session.dockerProvisionToken)
          throw new ConflictException('Clean up the retained controller preparation before deleting this session.');
        if (await this.managedRuntime?.hasAccess(id))
          throw new ConflictException(
            'Retain this session for audited managed SSH recovery. Re-enrolment creates a fresh management identity.',
          );
        if (session.managementControllerId) {
          const security = await this.management.status(session.managementControllerId);
          if (security && (security.recoveryRequired || ['key_enrolled', 'hardened'].includes(security.state)))
            throw new ConflictException('Recover the saved management access before deleting this session.');
        }
        if (session.enrollmentId !== null) {
          try {
            await this.wago.revokeEnrollmentById(session.enrollmentId, this.operationContext.getStore()?.assertOwned);
            await this.wago.deleteEnrollmentById(session.enrollmentId, this.operationContext.getStore()?.assertOwned);
          } catch {
            throw new ConflictException('Commissioning enrollment removal failed.');
          }
        }
        await this.operationContext.getStore()?.assertOwned();
        await this.sessions.delete({ id: id });
      }),
    );
  }

  async revoke(id: number): Promise<CommissioningSessionResponse> {
    return this.withControllerLock(id, () =>
      this.withDeliveryLock(id, async () => {
        const session = await this.sessions.get(id);
        if (!session) throw new NotFoundException('commissioning session not found');
        await this.revokeSessionEnrollment(session);
        session.state = 'revoked';
        session.pairingCode = null;
        session.failureReason = null;
        return this.toResponse(await this.save(session, 'revoked'));
      }),
    );
  }
}
