import { type WagoRemovalOptions } from '../../controllers/model';
import { WagoCommissioningSession } from './session.entity';

import { CommissioningSessionResponse } from '../model';

import { ConflictException, NotFoundException } from '@nestjs/common';

import { openWagoStorage } from '../../storage';

import { VERIFIER_PREFIX } from '../model';

import { commissioningCheckpoints, type CommissioningCheckpoint } from '../delivery/progress';

import { WagoCommissioningTransport } from '../delivery/transport';

import { isPlaceholderHostKey } from '../delivery/host-identity';
import { markClaimInterrupted } from './claim-retries';
import { attemptStartupTask, type WagoStartupFailure, type WagoStartupRecovery } from './startup-recovery';

const VERIFIER_UNAVAILABLE = 'Commissioning verifier is unavailable; credential revocation requires attention.';
const DELIVERY_INTERRUPTED = 'Delivery interrupted';

/** Recovery saved that this session is blocked, but could not revoke its broker credential yet. */
function owesRevocation(session: WagoCommissioningSession): boolean {
  if (session.enrollmentId === null) return false;
  if (session.state === 'revoked') return !session.pairingCode;
  return session.state === 'delivery_failed' && session.progressStep === DELIVERY_INTERRUPTED;
}

export abstract class WagoCommissioningProgress extends WagoCommissioningTransport {
  protected async withDeliveryLock<T>(id: number, operation: () => Promise<T>): Promise<T> {
    const previous = this.deliveryLocks.get(id) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => (release = resolve));
    const queued = previous.then(() => current);
    this.deliveryLocks.set(id, queued);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.deliveryLocks.get(id) === queued) this.deliveryLocks.delete(id);
    }
  }

  protected async toResponse(session: WagoCommissioningSession): Promise<CommissioningSessionResponse> {
    const {
      pairingCode: _pairingCode,
      deliveryToken: _deliveryToken,
      initiatingPrincipal: _principal,
      dockerProvisionToken: _dockerToken,
      ...response
    } = session;
    void _pairingCode;
    void _deliveryToken;
    void _principal;
    void _dockerToken;
    const deadline = this.activeDeadlines.get(session.id);
    return {
      ...response,
      operationDeadlineAt: deadline === undefined ? null : new Date(deadline).toISOString(),
      ...(_deliveryToken ? { runtimeRecoveryAvailable: true } : {}),
      ...((await this.managedRuntime?.hasAccess(session.id)) ? { managedAccessAvailable: true } : {}),
      ...(isPlaceholderHostKey(session.hostKeyFingerprint) ? { hostKeyPlaceholder: true } : {}),
    };
  }

  /**
   * With `startup`, only older sessions that did not change since startup are retired: a restart must not revoke a
   * setup that was begun after the completed one.
   */
  protected async retireSupersededSessions(
    hardwareId: string,
    completedSessionId: number,
    startup?: WagoStartupRecovery,
  ): Promise<void> {
    for (let skip = 0; ; skip += 100) {
      const sessions = await this.sessions.find({
        where: { hardwareId },
        orderBy: [{ field: 'id' }],
        limit: 100,
        offset: skip,
      });
      // Every revocation finishes before the caller's lease is released, also when one of them fails.
      const results = await Promise.allSettled(
        sessions
          .filter(
            (session) =>
              (startup ? session.id < completedSessionId : session.id !== completedSessionId) &&
              session.state !== 'completed' &&
              session.state !== 'revoked',
          )
          .map((session) =>
            this.withDeliveryLock(session.id, async () => {
              const current = await this.sessions.get(session.id);
              if (!current || current.state === 'completed' || current.state === 'revoked') return;
              if (startup?.untouched(current) === false) return;
              try {
                await this.revokeSessionEnrollment(current);
                current.state = 'revoked';
                current.pairingCode = null;
                current.failureReason = null;
                current.progressStep = 'Superseded by completed commissioning';
                current.progressDetail = 'A newer commissioning session claimed this controller.';
                await this.save(current, 'superseded_by_completed_session');
              } finally {
                startup?.wrote(current);
              }
            }),
          ),
      );
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;
      if (sessions.length < 100) break;
    }
  }

  protected async reconcileCompletedSessions(): Promise<WagoStartupFailure[]> {
    const failures: WagoStartupFailure[] = [];
    for (let skip = 0; ; skip += 100) {
      const page = await this.sessions.find({
        where: { state: 'completed' },
        orderBy: [{ field: 'id' }],
        limit: 100,
        offset: skip,
      });
      for (const session of page) {
        if (this.startup?.stopped) return failures;
        failures.push(...(await attemptStartupTask(() => this.reconcileCompletedSession(session))));
      }
      if (page.length < 100) return failures;
    }
  }

  private async reconcileCompletedSession({ id, hardwareId }: WagoCommissioningSession): Promise<void> {
    // Nothing to retire: do not take a lease that another operation may need.
    const older = { hardwareId, id: { lt: id }, state: { notIn: ['completed' as const, 'revoked' as const] } };
    if (!(await this.sessions.count(older))) return;
    await this.withControllerLock(
      id,
      async () => {
        if ((await this.sessions.get(id))?.state !== 'completed') return;
        await this.retireSupersededSessions(hardwareId, id, this.startup);
      },
      { wait: false },
    );
  }

  protected async recoverSessions(): Promise<WagoStartupFailure[]> {
    const failures: WagoStartupFailure[] = [];
    // Page the entire stable ID ordering: changing states must not skip rows.
    for (let skip = 0; ; skip += 100) {
      const page = await this.sessions.find({ orderBy: [{ field: 'id' }], limit: 100, offset: skip });
      for (const candidate of page) this.startup?.found(candidate);
      for (const candidate of page) {
        if (this.startup?.stopped) return failures;
        // An enrolled session needs no startup mutation. A background managed
        // check can legitimately hold its lease; do not retry for it.
        if (
          ['completed', 'awaiting_verification', 'claim_interrupted'].includes(candidate.state) &&
          !candidate.pairingCode &&
          !(candidate.dockerProvisionToken && ['starting', 'recovering'].includes(candidate.dockerProvisionState ?? ''))
        )
          continue;
        // Still invalidate later plaintext sessions when one broker is unavailable.
        for (const failure of await attemptStartupTask(() => this.recoverSession(candidate.id)))
          failures.push({
            error: failure.error,
            // The replay of saved discoveries has already passed an interrupted claim by.
            retry: async () => {
              await failure.retry();
              if (candidate.state === 'awaiting_claim' && !this.startup?.stopped)
                await this.replayDiscovery(candidate.id);
            },
          });
      }
      if (page.length < 100) return failures;
    }
  }

  private async recoverSession(id: number): Promise<void> {
    await this.withControllerLock(
      id,
      () =>
        this.withDeliveryLock(id, async () => {
          const session = await this.sessions.get(id);
          if (!session) return;
          // A claim attempt or an inspection may have saved the session since; its credential must still be revoked.
          if (this.startup?.untouched(session) === false && !owesRevocation(session)) return;
          try {
            await this.recoverLockedSession(session);
          } finally {
            this.startup?.wrote(session);
          }
        }),
      { wait: false },
    );
  }

  private async recoverLockedSession(session: WagoCommissioningSession): Promise<void> {
    if (session.state === 'recovery_revocation_pending') return;
    if (session.dockerProvisionToken && ['starting', 'recovering'].includes(session.dockerProvisionState ?? '')) {
      session.dockerProvisionState = 'recovery_required';
      session.failureReason = 'Controller preparation was interrupted. Clean up the retained attempt before retrying.';
      await this.save(session, 'controller_preparation_interrupted');
    }
    if (['completed', 'awaiting_verification', 'claim_interrupted'].includes(session.state) && !session.pairingCode)
      return;
    if (session.state === 'revoked' && !session.pairingCode) {
      await this.revokeSessionEnrollment(session);
      if (session.failureReason === VERIFIER_UNAVAILABLE) await this.settleInvalidVerifier(session);
      return;
    }
    try {
      this.decryptVerifier(session);
    } catch {
      await this.invalidateVerifier(session);
      return;
    }
    if (session.state === 'awaiting_claim') {
      await this.settleInterruptedClaim(session, 'claim_reconciled_after_restart');
    }
    if (session.state === 'delivering') {
      session.state = 'delivery_failed';
      session.progressStep = DELIVERY_INTERRUPTED;
      session.progressDetail =
        'Clean up the retained preparation or runtime installation before retrying with explicit SSH credentials.';
      session.failureReason = 'Commissioning was interrupted.';
      await this.save(session, 'delivery_interrupted');
    }
    // Also when an earlier attempt saved the interruption but could not revoke the credential.
    if (owesRevocation(session)) await this.revokeSessionEnrollment(session);
  }

  /**
   * Saves how a claim that stopped midway ended. Only while this process holds the controller: no claim runs then.
   * Returns whether the credential may be on the device, so that the claim must not be repeated.
   */
  protected async settleInterruptedClaim(session: WagoCommissioningSession, event: string): Promise<boolean> {
    const controller =
      session.enrollmentId === null
        ? null
        : await openWagoStorage(this.context).controllers.findOne({
            where: {
              hardwareId: session.hardwareId,
              mqttServerId: session.mqttServerId,
              enrollmentId: session.enrollmentId,
            },
          });
    // Claimed means the credential may be on the device: claiming again would replace it.
    const delivered = controller?.trustState === 'claimed';
    markClaimInterrupted(session, delivered);
    await this.save(session, event);
    return delivered;
  }

  protected async invalidateVerifier(session: WagoCommissioningSession): Promise<void> {
    // Persist the claim block before calling a broker which may be unavailable.
    session.state = 'revoked';
    session.pairingCode = null;
    session.progressStep = 'Commissioning session revoked';
    session.progressDetail = 'The saved verifier is unavailable. Create a new commissioning session.';
    session.failureReason = VERIFIER_UNAVAILABLE;
    await this.save(session, 'verifier_invalidated');
    await this.revokeSessionEnrollment(session);
    await this.settleInvalidVerifier(session);
  }

  private async settleInvalidVerifier(session: WagoCommissioningSession): Promise<void> {
    session.failureReason = null;
    await this.save(session, 'invalid_verifier_revoked');
  }

  protected async revokeSessionEnrollment(
    session: WagoCommissioningSession,
    options?: WagoRemovalOptions,
  ): Promise<void> {
    if (session.enrollmentId == null) return;
    await this.operationContext.getStore()?.assertOwned();
    try {
      await this.wago.revokeEnrollmentById(
        session.enrollmentId,
        this.operationContext.getStore()?.assertOwned,
        ...(options ? [options] : []),
      );
    } catch {
      throw new ConflictException('Commissioning credential revocation requires attention.');
    }
    session.enrollmentId = null;
    session.enrollmentExpiresAt = null;
    await this.save(session, 'enrollment_revoked');
  }

  protected decryptVerifier(session: WagoCommissioningSession): string {
    try {
      if (!session.pairingCode?.startsWith(VERIFIER_PREFIX)) throw new Error();
      const plaintext = this.context.secrets.decrypt(session.pairingCode.slice(VERIFIER_PREFIX.length));
      if (!/^[A-Za-z0-9_-]{43}$/.test(plaintext)) throw new Error();
      return plaintext;
    } catch {
      throw new ConflictException('Commissioning verifier is unavailable; create a new session.');
    }
  }

  protected encryptVerifier(plaintext: string): string {
    try {
      return VERIFIER_PREFIX + this.context.secrets.encrypt(plaintext);
    } catch {
      throw new ConflictException('Commissioning verifier encryption failed.');
    }
  }

  protected reportPreparationProgress(session: WagoCommissioningSession, checkpoint: CommissioningCheckpoint): void {
    const [percent, step, detail] = commissioningCheckpoints[checkpoint];
    if (session.progressStep === step) return;
    const updatedAt = new Date().toISOString();
    session.progressPercent = percent;
    session.progressStep = step;
    session.progressDetail = detail;
    const audit = JSON.parse(session.auditLog) as Array<{ at: string; event: string }>;
    audit.push({ at: updatedAt, event: `progress: ${step}` });
    session.auditLog = JSON.stringify(audit.slice(-50));
    session.updatedAt = updatedAt;
    const update = {
      progressPercent: percent,
      progressStep: step,
      progressDetail: detail,
      updatedAt,
      auditLog: session.auditLog,
    };
    const write = (this.transferWrites.get(session.id) ?? Promise.resolve())
      .then(async () => {
        await this.operationContext.getStore()?.assertOwned();
        await this.sessions.update({ id: session.id }, update);
      })
      .catch(() => this.context.logger?.warn('Could not update WAGO controller preparation progress.'));
    this.transferWrites.set(session.id, write);
    void write.then(() => {
      if (this.transferWrites.get(session.id) === write) this.transferWrites.delete(session.id);
    });
  }

  protected reportTransferProgress(session: WagoCommissioningSession, percent: number): void {
    const progressPercent = 55 + Math.round((percent * 15) / 100);
    session.progressPercent = progressPercent;
    session.progressStep = 'Transferring runtime';
    session.progressDetail = `Uploading runtime bundle: ${percent}%.`;
    const update = {
      progressPercent,
      progressStep: session.progressStep,
      progressDetail: session.progressDetail,
      updatedAt: new Date().toISOString(),
    };
    const write = (this.transferWrites.get(session.id) ?? Promise.resolve())
      .then(async () => {
        await this.operationContext.getStore()?.assertOwned();
        await this.sessions.update({ id: session.id }, update);
      })
      .catch(() => this.context.logger?.warn('Could not update WAGO runtime transfer progress.'));
    this.transferWrites.set(session.id, write);
    void write.then(() => {
      if (this.transferWrites.get(session.id) === write) this.transferWrites.delete(session.id);
    });
  }

  protected async updateProgress(
    session: WagoCommissioningSession,
    percent: number,
    step: string,
    detail: string,
  ): Promise<void> {
    session.progressPercent = percent;
    session.progressStep = step;
    session.progressDetail = detail;
    await this.save(session, `progress: ${step}`);
  }

  protected async save(session: WagoCommissioningSession, event: string): Promise<WagoCommissioningSession> {
    await this.operationContext.getStore()?.assertOwned();
    const audit = JSON.parse(session.auditLog) as Array<{ at: string; event: string }>;
    audit.push({ at: new Date().toISOString(), event });
    session.auditLog = JSON.stringify(audit.slice(-50));
    const updatedAt = new Date().toISOString();
    await this.persist({ ...session, updatedAt });
    // Only after the write: startup recovery recognises its own rows by the last version it really saved.
    session.updatedAt = updatedAt;
    return session;
  }

  /** Writes the whole session row. A removed session is never brought back. */
  protected async persist(session: WagoCommissioningSession): Promise<WagoCommissioningSession> {
    const { id, ...patch } = session;
    if (!(await this.sessions.update({ id }, patch))) throw new NotFoundException('commissioning session not found');
    return session;
  }
}
