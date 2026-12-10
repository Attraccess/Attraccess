import type { CommissioningSession } from '@attraccess/matter-contract';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService, STOP_GRACE_MS } from '../connection/connection.service';
import { DeviceAuditService } from '../devices/audit.service';
import { MatterChangeBus } from '../devices/change-bus';
import { MatterLabelService } from '../devices/label.service';
import { MatterDeviceReadService } from '../devices/live.service';
import { conflict, forbidden } from '../fabric/errors';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { INSECURE_SETUP_CODE, startFailure } from './errors';
import { MatterBleService, PluginBleUnavailableError } from '../ble/service';
import { MatterOperationGate } from './operation-gate';
import type { FinishInput, StartInput } from './schemas';
import { isActive, sessionView, type Session, type SessionView } from './session';
import {
  COMMISSIONING_TIMING,
  CommissioningSessionTracker,
  DEFAULT_TIMING,
  type CommissioningTiming,
} from './session-tracker';
import { CommissioningSettlement } from './settlement';

export { COMMISSIONING_TIMING, type CommissioningTiming };

/** The cancel a stopping plugin sends to a running session: short, the stop must not wait long. */
const SHUTDOWN_CANCEL_TIMEOUT_MS = 2_000;

/**
 * The plugin's side of commissioning. A session starts on the sidecar, which runs it asynchronously; the tracker
 * follows it by event and by polling, and the settlement records the outcome. Sessions live in memory: a restart of
 * either side ends one as `interrupted`, nothing stays locked, and the administrator starts again with a freshly entered
 * code. Nothing here ever holds or logs a setup code.
 */
@Injectable()
export class MatterCommissioningService implements OnModuleInit, OnModuleDestroy {
  private readonly unsubscribe: (() => void)[] = [];
  private readonly settlement: CommissioningSettlement;
  private readonly tracker: CommissioningSessionTracker;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService)
    private readonly connectionService: Pick<MatterConnectionService, 'connection'> &
      Partial<Pick<MatterConnectionService, 'beforeStopping'>>,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterChangeBus) private readonly changes: MatterChangeBus,
    @Inject(MatterOperationGate) private readonly gate: MatterOperationGate,
    @Inject(MatterDeviceReadService) reads: Pick<MatterDeviceReadService, 'node'>,
    @Inject(MatterLabelService) private readonly labels: Pick<MatterLabelService, 'write'>,
    @Inject(MatterBleService) private readonly ble: Pick<MatterBleService, 'available' | 'begin' | 'end'>,
    @Optional() @Inject(COMMISSIONING_TIMING) timing?: CommissioningTiming,
  ) {
    const connection = () => this.connectionService.connection;
    this.settlement = new CommissioningSettlement({
      context,
      connection,
      audit,
      changes,
      reads,
      onEnded: (sessionId) => void this.ble.end(sessionId),
    });
    this.tracker = new CommissioningSessionTracker({
      connection,
      settlement: this.settlement,
      timing: timing ?? DEFAULT_TIMING,
      warn: (message) => context.logger.warn?.(message),
    });
  }

  private get connection() {
    return this.connectionService.connection;
  }

  onModuleInit(): void {
    this.unsubscribe.push(...this.tracker.listen());
    // Runs before the connection closes when the plugin stops; left registered, it is idempotent.
    this.connectionService.beforeStopping?.(() => this.shutdown());
  }

  /** Ends running sessions as interrupted (`plugin_restart`) and cancels them on the sidecar. Bounded. */
  async onModuleDestroy(): Promise<void> {
    for (const stop of this.unsubscribe.splice(0)) stop();
    this.tracker.stop();
    let timer: NodeJS.Timeout | undefined;
    const grace = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, STOP_GRACE_MS);
      timer.unref();
    });
    await Promise.race([this.shutdown(), grace]);
    clearTimeout(timer);
  }

  private async shutdown(): Promise<void> {
    const active = [...this.tracker.sessions.values()].filter((session) => isActive(session) && !session.settling);
    await Promise.allSettled(
      active.map(async (session) => {
        // The cancel goes first, with a short deadline: the connection closes right after this.
        const cancelled = this.settlement.cancelOnSidecar(session.sidecarSessionId, SHUTDOWN_CANCEL_TIMEOUT_MS);
        await this.settlement.interrupt(session, 'plugin_restart');
        await cancelled;
      }),
    );
  }

  // --- the REST operations -----------------------------------------------------------------------------------------

  /** Starts a session on the sidecar. `input.setupCode` is passed on and dropped: nothing keeps it. */
  async start(input: StartInput, principal: PluginAuditPrincipal): Promise<SessionView> {
    const release = this.gate.enter('commissioning');
    let sidecar: CommissioningSession;
    try {
      const status = this.connection.status();
      if (status.state !== 'connected') {
        throw conflict('sidecar_unavailable', 'The Matter sidecar is not connected.');
      }
      // The setup code is a secret: never sent over plain HTTP to another machine.
      if (status.insecureTransport) throw forbidden('insecure_transport', INSECURE_SETUP_CODE);
      sidecar = await this.tracker.requestStart(input);
    } catch (error) {
      release();
      throw error instanceof SidecarClientError ? startFailure(error) : error;
    }
    let bluetooth: Session['bluetooth'];
    if (input.bluetooth) {
      try {
        const { relayId } = await this.ble.begin(sidecar.sessionId, principal.userId, input.bluetooth);
        bluetooth = { carrier: input.bluetooth.carrier, relayId: relayId ?? null };
      } catch (error) {
        // Nothing runs: free the gate and cancel the sidecar session that waits for a carrier.
        release();
        void this.settlement.cancelOnSidecar(sidecar.sessionId);
        throw error instanceof PluginBleUnavailableError
          ? conflict('ble_unavailable', 'This Attraccess host does not offer Bluetooth commissioning.')
          : error;
      }
    }
    const now = new Date().toISOString();
    const session: Session = {
      // The sidecar's own ID: a later run of the plugin finds in the audit log whether the session's end is recorded.
      id: sidecar.sessionId,
      userId: principal.userId,
      principal,
      state: 'pending',
      step: null,
      failure: null,
      attestation: null,
      overrideRequested: input.attestationOverride !== undefined,
      overrideAvailable: sidecar.attestationOverrideAllowed,
      nodeId: null,
      nodeLabel: null,
      labelWritable: false,
      endpoints: [],
      finished: false,
      finishing: false,
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      sidecarSessionId: sidecar.sessionId,
      streamInstanceId: this.tracker.currentStreamInstanceId,
      settling: false,
      unreachable: 0,
      ...(bluetooth ? { bluetooth } : {}),
    };
    this.settlement.holdGate(release);
    this.tracker.track(session);
    try {
      await this.settlement.record('matter.commissioning_started', session, {
        attestationOverride: session.overrideRequested,
      });
    } catch (error) {
      // Not audited, not run: the session ends at once and the sidecar's is cancelled.
      await this.settlement.abandon(session, error);
      return sessionView(session);
    }
    await this.settlement.apply(session, sidecar);
    return sessionView(session);
  }

  get(id: string, userId: number): SessionView {
    return sessionView(this.tracker.owned(id, userId));
  }

  /** The caller's newest session that is running, or succeeded and not yet named. Null when there is none. */
  current(userId: number): SessionView | null {
    const mine = [...this.tracker.sessions.values()]
      .filter((session) => session.userId === userId)
      .filter((session) => isActive(session) || (session.state === 'succeeded' && !session.finished))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return mine[0] ? sessionView(mine[0]) : null;
  }

  async cancel(id: string, userId: number): Promise<SessionView> {
    const session = this.tracker.owned(id, userId);
    if (!isActive(session) || session.settling) return sessionView(session);
    try {
      const sidecar = await this.connection.request('commissioning.cancel', {
        params: { sessionId: session.sidecarSessionId },
      });
      await this.settlement.apply(session, sidecar);
    } catch (error) {
      if (error instanceof SidecarClientError && error.code === 'not_found') {
        await this.settlement.interrupt(session, 'sidecar_restart');
      } else if (isActive(session) && !session.settling) {
        // The sidecar cannot confirm: the session ends here, and a late success shows up in the device list.
        await this.settlement.interrupt(session, 'connection_lost');
      }
    }
    return sessionView(session);
  }

  /**
   * The naming step: writes the NodeLabel of the device and of its bridged parts. Only the user who commissioned, once,
   * after success. A failed write leaves the step open to try again.
   */
  async finish(id: string, userId: number, input: FinishInput): Promise<SessionView> {
    const session = this.tracker.owned(id, userId);
    const { nodeId } = session;
    if (session.state !== 'succeeded' || nodeId === null) {
      throw conflict('not_succeeded', 'Only a commissioning session that succeeded can be finished.');
    }
    if (session.finished || session.finishing) {
      throw conflict('already_finished', 'This session was already finished.');
    }
    const writable = new Set(
      session.endpoints.filter((endpoint) => endpoint.labelWritable).map((endpoint) => endpoint.endpointId),
    );
    for (const entry of input.endpoints ?? []) {
      if (!writable.has(entry.endpointId)) throw new NotFoundException('This part has no name that can be written.');
    }
    const writes = [
      ...(input.label === undefined ? [] : [{ endpointId: 0, label: input.label }]),
      ...(input.endpoints ?? []),
    ];
    // Before the first await: a second request arriving meanwhile is refused instead of writing and auditing again.
    session.finishing = true;
    try {
      for (const write of writes) await this.labels.write(nodeId, write, session.principal);
    } finally {
      session.finishing = false;
    }
    session.finished = true;
    session.updatedAt = new Date().toISOString();
    session.nodeLabel = input.label ?? session.nodeLabel;
    this.changes.inventoryChanged();
    await this.audit.record(
      'matter.commissioning_finished',
      session.principal,
      { type: 'matter.commissioning_session', sessionId: session.id },
      {
        sessionRef: session.id,
        nodeId,
        nameSet: input.label !== undefined,
        endpointNames: input.endpoints?.length ?? 0,
      },
    );
    return sessionView(session);
  }
}
