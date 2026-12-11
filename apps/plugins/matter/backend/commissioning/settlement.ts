// The terminal half of a commissioning session: what the plugin does once the sidecar reports an outcome, or once the
// plugin itself ends a session (interruption). Every path ends the session and frees the operation gate, also when the
// database or the audit fails on the way: a session must never stay running and keep every fabric operation `busy`.
import type { CommissioningSession, DeviceFacts } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import type { SidecarConnection } from '../client/connection';
import { redactSecrets, SidecarClientError } from '../client/errors';
import type { InterruptReason } from '../connection/audit';
import type { DeviceAuditService } from '../devices/audit.service';
import type { MatterChangeBus } from '../devices/change-bus';
import { endpointView, factsOf, type MatterDeviceReadService } from '../devices/live.service';
import type { Detail } from '../devices/subject';
import { isActive, type Session, type SessionFailure } from './session';
import { auditSubjectId } from '../devices/subject';

const SUBJECT = 'matter.commissioning_session' as const;
const ENDINGS: ReadonlySet<string> = new Set(
  ['failed', 'interrupted', 'cancelled'].map((end) => `matter.commissioning_${end}`),
);
/**
 * Interruptions after which the sidecar may still run the session: it is cancelled there, nothing resumes. A stopping
 * plugin sends its own, shorter cancel (`plugin_restart`).
 */
const CANCEL_ON: ReadonlySet<InterruptReason> = new Set<InterruptReason>(['connection_lost', 'timeout']);
const CANCEL_TIMEOUT_MS = 5_000;
/** Cancels still to confirm after a reconnect; the oldest is dropped beyond this (the sidecar's deadline ends it). */
const MAX_UNCONFIRMED_CANCELS = 16;

export type SettlementDeps = {
  context: PluginContext;
  connection: () => SidecarConnection;
  audit: DeviceAuditService;
  changes: MatterChangeBus;
  reads: Pick<MatterDeviceReadService, 'node'>;
  /** Called once when a session reaches its terminal state: the Bluetooth carrier it held is released. */
  onEnded?: (sessionId: string) => void;
};

export class CommissioningSettlement {
  private releaseGate: (() => void) | null = null;
  /** Sidecar sessions the plugin ended whose cancel the sidecar has not confirmed yet. */
  private readonly unconfirmedCancels = new Set<string>();

  constructor(private readonly deps: SettlementDeps) {}

  /** The release of the operation gate the running session holds. One session at a time. */
  holdGate(release: () => void): void {
    this.releaseGate = release;
  }

  /** Takes over what the sidecar says about the session. Terminal outcomes are handled once. */
  async apply(session: Session, sidecar: CommissioningSession): Promise<void> {
    if (!isActive(session) || session.settling) return;
    try {
      await this.take(session, sidecar);
    } catch (error) {
      await this.abandon(session, error);
    }
  }

  private async take(session: Session, sidecar: CommissioningSession): Promise<void> {
    session.step = sidecar.step;
    session.overrideAvailable = sidecar.attestationOverrideAllowed;
    const overriddenBefore = session.attestation?.status === 'overridden';
    session.attestation = sidecar.attestation;
    session.updatedAt = new Date().toISOString();
    if (sidecar.attestation?.status === 'overridden' && !overriddenBefore) {
      // A dangerous action: audited as its own entry with the finding types, never anything of the certificate chain.
      await this.record('matter.commissioning_attestation_overridden', session, {
        findings: sidecar.attestation.findings.join(','),
      });
      // Another refresh may have settled the session while the audit was written: it must not come back to life.
      if (!isActive(session) || session.settling) return;
    }
    if (sidecar.state === 'pending' || sidecar.state === 'running') {
      session.state = sidecar.state;
      return;
    }
    session.settling = true;
    if (sidecar.state === 'failed') return this.settleFailure(session, sidecar);
    if (sidecar.nodeId === null) return this.fail(session, { code: 'internal' });
    await this.succeed(session, sidecar.nodeId);
  }

  /**
   * The session could not be handled to its end (an audit error). It ends as `internal` failure, its sidecar session
   * is cancelled and the gate is freed; a device that joined meanwhile is in the device list.
   */
  async abandon(session: Session, error: unknown): Promise<void> {
    const reason = error instanceof Error ? redactSecrets(error.message) : 'unknown error';
    this.deps.context.logger.warn?.(`A Matter commissioning session could not be settled: ${reason}`);
    if (!isActive(session)) return;
    session.state = 'failed';
    session.failure = { code: 'internal' };
    this.finishSession(session);
    void this.cancelOnSidecar(session.sidecarSessionId);
    this.deps.changes.inventoryChanged();
    await this.record('matter.commissioning_failed', session, {
      failure: 'internal',
      ...(session.step ? { step: session.step } : {}),
    }).catch(() => undefined);
  }

  private async settleFailure(session: Session, sidecar: CommissioningSession): Promise<void> {
    const failure = sidecar.failure ?? { code: 'internal' as const };
    if (failure.code === 'interrupted') return this.interrupt(session, 'sidecar_restart', true);
    await this.fail(session, {
      code: failure.code,
      ...(failure.attestationFindings ? { attestationFindings: failure.attestationFindings } : {}),
      ...(failure.existingNodeId ? { existingNodeId: failure.existingNodeId } : {}),
      ...(failure.carrierReason ? { carrierReason: failure.carrierReason } : {}),
    });
  }

  /** The sidecar added the device. What the naming step shows is read from it; the audit entry names it. */
  private async succeed(session: Session, nodeId: string): Promise<void> {
    session.nodeId = nodeId;
    let fabricId: string | null = null;
    let device: DeviceFacts | null = null;
    try {
      const live = await this.deps.reads.node(nodeId);
      fabricId = live.fabricId;
      device = factsOf(live.node);
      session.nodeLabel = live.node.nodeLabel;
      session.labelWritable = live.node.labelWritable;
      session.endpoints = live.node.endpoints.map((endpoint) => {
        // The same reading of an endpoint as the device pages, so the naming step and the device page agree.
        const view = endpointView(live.node, endpoint, live.health);
        const { endpointId, parentEndpointId, deviceTypes, profile, profiles, label, labelWritable } = view;
        const nodeLabel = view.bridged?.nodeLabel ?? null;
        return { endpointId, parentEndpointId, deviceTypes, profile, profiles, label, labelWritable, nodeLabel };
      });
    } catch {
      this.deps.context.logger.warn?.('A commissioned Matter device could not be read.');
    }
    session.state = 'succeeded';
    session.step = 'completed';
    this.finishSession(session);
    this.deps.changes.inventoryChanged();
    // Warning- and info-level findings did not stop the attempt; their types are kept with the outcome.
    const findings = session.attestation?.findings ?? [];
    await this.deps.audit.record(
      'matter.node_commissioned',
      session.principal,
      { type: 'matter.node', fabricId, nodeId, device },
      {
        category: 'security',
        sessionRef: session.id,
        attestation: session.attestation?.status === 'overridden' ? 'overridden' : 'verified',
        ...(findings.length > 0 ? { findings: findings.join(',') } : {}),
      },
    );
  }

  async fail(session: Session, failure: SessionFailure): Promise<void> {
    session.state = 'failed';
    session.failure = failure;
    this.finishSession(session);
    // The device may have joined the fabric anyway: the list shows what is there.
    this.deps.changes.inventoryChanged();
    if (failure.code === 'cancelled') {
      await this.record('matter.commissioning_cancelled', session, {});
      return;
    }
    await this.record('matter.commissioning_failed', session, {
      failure: failure.code,
      ...(session.step ? { step: session.step } : {}),
      ...(failure.attestationFindings ? { findings: failure.attestationFindings.join(',') } : {}),
      ...(failure.existingNodeId ? { existingNodeId: failure.existingNodeId } : {}),
      ...(failure.carrierReason ? { carrierReason: failure.carrierReason } : {}),
    });
  }

  /**
   * Ends the session as `interrupted`. Where the sidecar may still run it, it is cancelled there too (best effort, and
   * again after a reconnect), so "Start again" is not refused as busy. `force`: the caller already holds the session's
   * terminal handling (the sidecar itself reported the interruption).
   */
  async interrupt(session: Session, reason: InterruptReason, force = false): Promise<void> {
    if (!isActive(session) || (session.settling && !force)) return;
    session.settling = true;
    session.state = 'interrupted';
    session.failure = { code: 'interrupted' };
    this.finishSession(session);
    const cancelled = CANCEL_ON.has(reason) ? this.cancelOnSidecar(session.sidecarSessionId) : Promise.resolve();
    // The device's fail-safe rolls back a half-done attempt; one that completed on the sidecar is in the device list.
    this.deps.changes.inventoryChanged();
    try {
      await this.record('matter.commissioning_interrupted', session, { reason });
    } finally {
      await cancelled;
    }
  }

  /** Asks the sidecar to cancel a session. Never throws; an unconfirmed cancel is sent again after a reconnect. */
  async cancelOnSidecar(sidecarSessionId: string, timeoutMs = CANCEL_TIMEOUT_MS): Promise<void> {
    try {
      await this.deps
        .connection()
        .request('commissioning.cancel', { params: { sessionId: sidecarSessionId }, timeoutMs });
      this.unconfirmedCancels.delete(sidecarSessionId);
    } catch (error) {
      if (error instanceof SidecarClientError && error.kind === 'request') {
        // The sidecar answered (`not_found` after its restart, for example): nothing left to cancel.
        this.unconfirmedCancels.delete(sidecarSessionId);
        return;
      }
      this.unconfirmedCancels.add(sidecarSessionId);
      if (this.unconfirmedCancels.size > MAX_UNCONFIRMED_CANCELS) {
        const [oldest] = this.unconfirmedCancels;
        this.unconfirmedCancels.delete(oldest);
      }
    }
  }

  /** Sends the cancels the sidecar could not confirm while it was unreachable. Never throws. */
  async flushCancels(): Promise<void> {
    for (const id of [...this.unconfirmedCancels]) await this.cancelOnSidecar(id);
  }

  inventoryChanged(): void {
    this.deps.changes.inventoryChanged();
  }

  private finishSession(session: Session): void {
    const now = new Date().toISOString();
    session.updatedAt = now;
    session.finishedAt = now;
    session.settling = false;
    // One session at a time: the gate it held is free again.
    this.releaseGate?.();
    this.releaseGate = null;
    this.deps.onEnded?.(session.id);
  }

  /** Whether the audit log already holds how this session ended. False when it cannot be read. */
  async endRecorded(sessionRef: string): Promise<boolean> {
    const { audit } = this.deps.context;
    const page = await audit?.query?.({ subject: { type: SUBJECT, id: auditSubjectId(sessionRef) } });
    return page?.status === 'ok' && page.items.some((entry) => ENDINGS.has(entry.action));
  }

  record(
    action: string,
    session: Session | null,
    details: Record<string, Detail>,
    ref: string = session?.id ?? randomUUID(),
  ): Promise<void> {
    return this.deps.audit.record(
      action,
      session?.principal ?? null,
      { type: SUBJECT, sessionId: ref },
      { sessionRef: ref, ...details },
    );
  }
}
