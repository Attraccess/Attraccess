import type { DeviceEventPayload, DeviceFacts, DeviceStatePayload, NodeHealth } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { HealthState } from '../../shared/devices';
import { CLUSTER, COMMISSIONED_FABRICS, LOCK_EVENTS } from '../../shared/profiles';
import { canonicalJson } from '../commands/canonical';
import { forgetBatteryNotices } from '../battery/notices';
import { MatterCommandRegistry } from '../commands/registry';
import { MatterConnectionService } from '../connection/connection.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage, type MatterTables } from '../plugin-storage/access';
import { actuationOf, type OriginFacts } from './actuation';
import type { ActuationOrigin } from '../connection/audit';
import { DeviceAuditService } from './audit.service';
import { deviceEventId, MatterChangeBus, type EventObservation } from './change-bus';
import {
  bigOrNull,
  completeRecovery,
  historyRow,
  markAllUnobserved,
  markMissed,
  markUnobserved,
  pruneKeys,
  saveRow,
  takeKey,
} from './history-ledger';
import { enumLabels, ORIGIN_LABELS } from './labels';
import { MatterDeviceReadService } from './live.service';
import { healthTransition } from './transitions';
import { compact, nodeKey, type AuditSubject, type Detail } from './subject';

/** At most one audit entry per node and health transition in this window: a flapping link is not a flood. */
export const HEALTH_AUDIT_WINDOW_MS = 15 * 60_000;
/**
 * A lock change this soon after a plugin command that asked for it (same endpoint, the value it asked for) can be
 * attributed to that command, once (see `MatterCommandRegistry.explains`); a command still pending always counts.
 */
export const OWN_COMMAND_WINDOW_MS = 2 * 60_000;
const LEDGER_PRUNE_EVERY_MS = 60 * 60_000;
const DOOR_LOCK = CLUSTER.doorLock;
/** The state key of DoorLock LockState: the one lock commands change. */
const LOCK_STATE_KEY = 'doorLock.lockState';
/** The LockState a LockOperation's LockOperationTypeEnum leaves: Lock, Unlock, Unlatch. */
const LOCK_STATE_AFTER_OPERATION: Readonly<Record<number, number>> = { 0: 1, 1: 2, 4: 3 };
/** Origins that say for sure who operated a lock; `unknown` leaves it to the lock state report. */
const CONCLUSIVE_ORIGINS: ReadonlySet<ActuationOrigin> = new Set([
  'attraccess_command',
  'manual',
  'keypad',
  'automatic',
  'schedule',
  'device',
]);

/** Who last changed a lock: Attraccess's own command, or anything else. */
export type LockChangeSource = 'attraccess' | 'external';
export type LockChangeListener = (
  at: { fabricId?: string; nodeId: string; endpointId: number },
  source: LockChangeSource,
  observedAt: string,
  /** By the sidecar's clock; `observedAt` may be the lock's own. */
  receivedAt: string,
) => void;
/** Whether a reported attribute is `COMMISSIONED_FABRICS`, the device's fabric (administrator) count. */
export const isCommissionedFabrics = (payload: Pick<DeviceStatePayload, 'clusterId' | 'attributeId'>) =>
  payload.clusterId === COMMISSIONED_FABRICS.clusterId && payload.attributeId === COMMISSIONED_FABRICS.attributeId;

/** Something the stream delivered for this service, already validated against the contract. */
export type DeviceStreamEvent =
  | { type: 'device.event'; payload: DeviceEventPayload; receivedAt: string }
  | { type: 'subscription.report'; payload: NodeHealth; receivedAt: string }
  /** Only OperationalCredentials CommissionedFabrics. */
  | { type: 'device.state'; payload: DeviceStatePayload; receivedAt: string };

type NodeSubject = Extract<AuditSubject, { type: 'matter.node' }>;
type PendingAudit = { action: string; subject: NodeSubject; details: Record<string, Detail>; failed?: boolean };

const subjectOf = (payload: {
  fabricId?: string;
  nodeId: string;
  endpointId?: number;
  device?: DeviceFacts;
}): NodeSubject => ({
  type: 'matter.node',
  fabricId: payload.fabricId ?? null,
  nodeId: payload.nodeId,
  endpointId: payload.endpointId,
  device: payload.device,
});

/**
 * Device events, node health and the history. Every event passes the ledger first, so a replayed stream, a priming
 * report and a recovery read of the same event change nothing twice. The sidecar derives health; only the unreachable,
 * faulted and recovered edges are audited, rate limited. Observed actuations are recorded as the system with their
 * origin, never as an Attraccess user.
 */
@Injectable()
export class MatterDeviceEventService {
  private readonly recoveryHandlers = new Set<(nodeKeys: string[]) => void>();
  private readonly lockChangeListeners = new Set<LockChangeListener>();
  /** Node → whether its subscription was up at the last report, to notice a loss. */
  private readonly subscribed = new Map<string, boolean>();
  /** Node → the `changedAt` of the last `node_restarted` report acted on. */
  private readonly restartsSeen = new Map<string, string>();
  /** Node → the tail of its ledger writes (see {@link queued}). */
  private readonly nodeQueues = new Map<string, Promise<unknown>>();
  /**
   * Node → Attraccess's own fabric index on the device, once read. It never changes while the node stays in the fabric,
   * so a lock event costs a device read at most once per node and process (ingestion is serial).
   */
  private readonly ownFabricIndexes = new Map<string, number>();
  private lastPrune = 0;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterCommandRegistry) private readonly commands: MatterCommandRegistry,
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
  ) {}

  private get storage() {
    return matterStorage(this.context);
  }

  /** A node's missed events can be read again (its subscription came back, or it restarted). */
  onRecoveryNeeded(handler: (nodeKeys: string[]) => void): () => void {
    this.recoveryHandlers.add(handler);
    return () => this.recoveryHandlers.delete(handler);
  }

  /** A live LockOperation event said for sure who operated a lock (see {@link CONCLUSIVE_ORIGINS}). */
  onLockChange(listener: LockChangeListener): () => void {
    this.lockChangeListeners.add(listener);
    return () => this.lockChangeListeners.delete(listener);
  }

  /**
   * Applies stream events in order. Each runs in a transaction of its own; one failing never blocks the others.
   * Returns the events that could not be applied, so the caller can have them read again.
   */
  async ingest(events: readonly DeviceStreamEvent[]): Promise<DeviceStreamEvent[]> {
    const failed: DeviceStreamEvent[] = [];
    for (const item of events) {
      try {
        if (item.type === 'device.event') await this.ingestEvent(item.payload, item.receivedAt);
        else if (item.type === 'subscription.report') await this.ingestHealth(item.payload, item.receivedAt);
        else await this.ingestCommissionedFabrics(item.payload, item.receivedAt);
      } catch {
        failed.push(item);
        this.context.logger.warn?.(`A Matter ${item.type} event could not be applied.`);
      }
    }
    await this.prune();
    return failed;
  }

  /**
   * One device event. `recoverFrom` (for recovery reads) bounds what is audited as recovered: events below it happened
   * before the plugin's baseline and were never part of any observed range.
   */
  async ingestEvent(payload: DeviceEventPayload, receivedAt: string, recoverFrom: bigint | null = null): Promise<void> {
    const key = nodeKey(payload.fabricId, payload.nodeId);
    const observation: EventObservation =
      payload.source === 'read' ? 'recovered' : payload.priming ? 'priming' : 'live';
    const auditable = await this.queued(key, () =>
      this.storage.transaction(async (tables) => {
        if (!(await takeKey(tables, deviceEventId(payload), receivedAt))) return null;
        const row = await historyRow(tables, key, receivedAt);
        const number = BigInt(payload.eventNumber);
        const last = bigOrNull(row.lastEventNumber);
        // Live events were watched as they happened. A priming or recovered one is history only when it lies in a
        // range the plugin was observing before: above its baseline, and for a recovery inside the range it lost.
        const counts =
          observation === 'live' ||
          (last !== null && number > last && (recoverFrom === null || number >= recoverFrom)) ||
          (observation === 'recovered' && recoverFrom !== null && number >= recoverFrom);
        row.lastEventNumber = (last === null || number > last ? number : last).toString();
        await saveRow(tables, row, receivedAt);
        return counts;
      }),
    );
    // Already applied.
    if (auditable === null) return;
    const missed = auditable && observation !== 'live';
    this.bus.deviceEvent({ id: deviceEventId(payload), observation, missed, event: payload });
    if (!auditable) return;
    // Only now, for an event that is history: a duplicate or priming event never waits for a device read.
    const facts = await this.originFacts(payload, key, receivedAt);
    const entry = actuationOf(payload, facts);
    if (entry && observation === 'live') this.noteLockOperation(payload, entry.origin, facts, receivedAt);
    if (entry?.details.change === 'node_left') this.ownFabricIndexes.delete(key);
    // Leaving the fabric during Attraccess's own removal is the removal, which the audit log already records.
    const ownRemoval = entry?.details.change === 'node_left' && this.bus.isDeparting(payload.nodeId);
    if (!entry || ownRemoval) return;
    await this.record({
      action: entry.action,
      subject: subjectOf(payload),
      failed: entry.action === 'matter.lock_operation_failed',
      details: compact({
        category: entry.category,
        origin: entry.origin,
        originLabel: ORIGIN_LABELS[entry.origin],
        // A priming event the plugin had not seen was found, not watched: it counts as recovered.
        observation: observation === 'live' ? 'live' : 'recovered',
        eventNumber: payload.eventNumber,
        deviceTimestamp: payload.deviceTimestamp,
        systemTimestampMs: payload.systemTimestampMs,
        receivedAt,
        ...entry.details,
      }),
    });
  }

  /** The sidecar's report of a node's health: marks broken observation and records the health edges. */
  async ingestHealth(report: NodeHealth, receivedAt: string): Promise<void> {
    this.bus.healthReport(report);
    const key = nodeKey(report.fabricId, report.nodeId);
    const wasActive = this.subscribed.get(key) === true;
    this.subscribed.set(key, report.subscriptionActive);
    // The sidecar keeps the reason until the next one: a restart is the same restart while `changedAt` is the same.
    const restarted = report.reason === 'node_restarted' && this.restartsSeen.get(key) !== report.changedAt;
    if (restarted) this.restartsSeen.set(key, report.changedAt);
    const outcome = await this.queued(key, () =>
      this.storage.transaction(async (tables) => {
        const row = await historyRow(tables, key, receivedAt);
        const baseline = bigOrNull(row.lastEventNumber) ?? bigOrNull(report.maxEventNumber);
        const marked =
          ((wasActive && !report.subscriptionActive) || restarted) && markUnobserved(row, receivedAt, baseline);
        const known = row.knownHealthState as HealthState | null;
        const transition = healthTransition(known, report.state);
        const stateChanged = report.state !== 'unknown' && report.state !== known;
        if (stateChanged) row.knownHealthState = report.state;
        // Most reports only renew the timestamps: the row is written only when something it keeps changed.
        if (marked || stateChanged) await saveRow(tables, row, receivedAt);
        // A node Attraccess removes going offline is the removal, not a device problem.
        const due =
          transition !== null &&
          !this.bus.isDeparting(report.nodeId) &&
          (await this.healthAuditDue(tables, key, transition, receivedAt));
        return {
          transition: due ? transition : null,
          previous: known,
          changed: report.state !== known,
          recover: restarted || (!wasActive && report.subscriptionActive && row.recoverFrom !== null),
        };
      }),
    );
    if (outcome.changed) this.bus.healthChanged({ nodeId: report.nodeId, state: report.state });
    if (outcome.transition) {
      await this.record({
        action: 'matter.node_health_changed',
        subject: subjectOf(report),
        details: compact({
          category: 'operational',
          origin: 'device',
          originLabel: ORIGIN_LABELS.device,
          observation: 'live',
          transition: outcome.transition,
          healthState: report.state,
          previousHealthState: outcome.previous,
          reason: report.reason,
          fault: report.fault,
          receivedAt,
        }),
      });
    }
    if (outcome.recover) this.recover([key]);
  }

  /**
   * The device's number of fabrics changed: another ecosystem was given access (a share) or lost it. The first value
   * seen is the baseline; a value found by a priming report or a snapshot is a change nobody watched.
   */
  async ingestCommissionedFabrics(payload: DeviceStatePayload, receivedAt: string): Promise<void> {
    if (!isCommissionedFabrics(payload) || typeof payload.value !== 'number' || payload.fabricId === undefined) return;
    const count = payload.value;
    const key = nodeKey(payload.fabricId, payload.nodeId);
    const previous = await this.queued(key, () =>
      this.storage.transaction(async (tables) => {
        const row = await historyRow(tables, key, receivedAt);
        const before = row.commissionedFabrics;
        if (before === count) return null;
        row.commissionedFabrics = count;
        await saveRow(tables, row, receivedAt);
        return before;
      }),
    );
    if (previous === null) return;
    const live = payload.source === 'subscription_report' && payload.priming !== true;
    await this.record({
      action: 'matter.administrators_changed',
      subject: subjectOf(payload),
      details: compact({
        category: 'security',
        origin: 'external_fabric',
        originLabel: ORIGIN_LABELS.external_fabric,
        observation: live ? 'live' : 'recovered',
        change: count > previous ? 'fabric_added' : 'fabric_removed',
        commissionedFabrics: count,
        previousCommissionedFabrics: previous,
        receivedAt,
      }),
    });
    this.bus.inventoryChanged();
  }

  /**
   * The lock moved. It is Attraccess's doing only when a lock command of the same endpoint asked for the reported value
   * (or one of its `also` values) and is still pending, or settled recently with this as its one change (the report
   * that confirmed it, or the first change after it); otherwise another fabric, the keypad, the knob or an app moved it,
   * which is recorded. Returns who changed it, or null when the report is not a lock state.
   */
  async recordExternalLockChange(payload: DeviceStatePayload, previous: unknown): Promise<LockChangeSource | null> {
    if (payload.clusterId !== DOOR_LOCK || payload.attributeId !== 0) return null;
    const { nodeId, endpointId, observedAt } = payload;
    const since = Date.parse(observedAt) - OWN_COMMAND_WINDOW_MS;
    const value = canonicalJson(payload.value);
    const own = this.commands.explains(nodeId, endpointId, LOCK_STATE_KEY, since, value, observedAt);
    // Judged first: a settled command explains only the first change after it, which may be this one.
    this.commands.noteChange(nodeId, endpointId, LOCK_STATE_KEY, observedAt);
    if (own) return 'attraccess';
    const details = compact({
      category: 'security',
      origin: 'unknown',
      originLabel: ORIGIN_LABELS.unknown,
      observation: 'live',
      lockState: typeof payload.value === 'number' ? payload.value : undefined,
      previousLockState: typeof previous === 'number' ? previous : undefined,
      receivedAt: payload.observedAt,
    });
    await this.record({
      action: 'matter.lock_state_changed',
      subject: subjectOf(payload),
      details: { ...details, ...enumLabels(details) },
    });
    return 'external';
  }

  // --- recovery support --------------------------------------------------------------------------

  /** Observation broke for every node: each with a baseline must recover its events from there. */
  async markUnobserved(now = new Date().toISOString()): Promise<void> {
    await this.storage.transaction((tables) => markAllUnobserved(tables, now));
  }

  /** These events reached the plugin but could not be applied: each node recovers from the lowest of them. */
  async markMissed(events: readonly DeviceEventPayload[], now = new Date().toISOString()): Promise<void> {
    await this.storage.transaction((tables) => markMissed(tables, events, now));
  }

  /** Nodes whose events must be recovered (`nodeKey` and the first event number to read). */
  async pendingRecovery(nodeKeys?: readonly string[]): Promise<{ node: string; recoverFrom: string }[]> {
    const rows = await this.storage.tables.nodeHistory.find({
      where: { recoverFrom: { ne: null }, ...(nodeKeys ? { node: { in: [...nodeKeys] } } : {}) },
    });
    return rows.map((row) => ({ node: row.node, recoverFrom: row.recoverFrom as string }));
  }

  /** The node left the fabric: nothing about it needs reading any more. */
  async forget(fabricId: string, nodeId: string): Promise<void> {
    const key = nodeKey(fabricId, nodeId);
    this.subscribed.delete(key);
    this.ownFabricIndexes.delete(key);
    await this.storage.tables.nodeHistory.delete({ node: key });
    await forgetBatteryNotices(this.storage.tables, fabricId, nodeId);
  }

  /**
   * Ends a recovery: `lostTo` is the last event number the device no longer held, or null when nothing was lost.
   * Exactly one gap entry per lost range. `continueFrom` keeps the node pending from there.
   */
  async completeRecovery(node: string, lostTo: bigint | null, continueFrom: bigint | null = null): Promise<boolean> {
    const now = new Date().toISOString();
    const gap = await this.queued(node, () =>
      this.storage.transaction((tables) => completeRecovery(tables, node, { lostTo, continueFrom }, now)),
    );
    if (!gap) return false;
    const [fabricId, nodeId] = node.split(':');
    await this.record({
      action: 'matter.history_gap',
      subject: { ...(await this.reads.subject(nodeId)), fabricId },
      details: compact({
        category: 'security',
        origin: 'unknown',
        originLabel: ORIGIN_LABELS.unknown,
        observation: 'recovered',
        fromEventNumber: gap.from.toString(),
        toEventNumber: gap.to.toString(),
        unobservedSince: gap.unobservedSince,
        receivedAt: now,
      }),
    });
    return true;
  }

  // --- helpers -----------------------------------------------------------------------------------

  private recover(nodeKeys: string[]): void {
    for (const handler of this.recoveryHandlers) handler(nodeKeys);
  }

  private async prune(now = Date.now()): Promise<void> {
    if (now - this.lastPrune < LEDGER_PRUNE_EVERY_MS) return;
    this.lastPrune = now;
    try {
      await this.storage.transaction((tables) => pruneKeys(tables, new Date(now)));
    } catch {
      this.context.logger.debug?.('The Matter history ledger could not be pruned.');
    }
  }

  private async record(entry: PendingAudit): Promise<void> {
    await this.audit.record(entry.action, null, entry.subject, entry.details, entry.failed ? 'failed' : 'succeeded');
  }

  /** One entry per node and transition in each window, also across restarts: the window's key is in the ledger. */
  private healthAuditDue(tables: MatterTables, node: string, transition: string, now: string) {
    const bucket = Math.floor(Date.parse(now) / HEALTH_AUDIT_WINDOW_MS);
    return takeKey(tables, `health:${node}:${transition}:${bucket}`, now);
  }

  /**
   * Only a lock event needs to know Attraccess's own fabric index on the device and whether a command of Attraccess
   * explains it: a lock command of the same endpoint, pending or recent, that asked for the state the operation leaves.
   */
  private async originFacts(payload: DeviceEventPayload, key: string, receivedAt: string): Promise<OriginFacts> {
    if (payload.clusterId !== DOOR_LOCK) return { ownFabricIndex: null, ownCommandRecent: false };
    const operationType = payload.data?.lockOperationType;
    const leaves = typeof operationType === 'number' ? LOCK_STATE_AFTER_OPERATION[operationType] : undefined;
    const ownCommandRecent = this.commands.explains(
      payload.nodeId,
      payload.endpointId,
      LOCK_STATE_KEY,
      Date.parse(receivedAt) - OWN_COMMAND_WINDOW_MS,
      leaves === undefined ? undefined : canonicalJson(leaves),
    );
    return { ownFabricIndex: await this.ownFabricIndex(payload.nodeId, key), ownCommandRecent };
  }

  /**
   * A live LockOperation whose source says for sure who operated the lock gives its last change: Attraccess only for
   * its own command (its fabric, explained by a command), anything else external. A remote operation from a fabric
   * that cannot be told from Attraccess's own (its index unknown), or an unspecified source, says nothing.
   */
  private noteLockOperation(
    payload: DeviceEventPayload,
    origin: ActuationOrigin,
    facts: OriginFacts,
    receivedAt: string,
  ): void {
    if (payload.clusterId !== DOOR_LOCK || payload.eventId !== LOCK_EVENTS.lockOperation) return;
    const conclusive =
      CONCLUSIVE_ORIGINS.has(origin) || (origin === 'external_fabric' && facts.ownFabricIndex !== null);
    if (!conclusive) return;
    const source: LockChangeSource = origin === 'attraccess_command' ? 'attraccess' : 'external';
    const observedAt = payload.deviceTimestamp ?? receivedAt;
    for (const listener of this.lockChangeListeners) listener(payload, source, observedAt, payload.receivedAt);
  }

  /** Attraccess's own fabric index on the node, read once and kept; null (not kept) while it cannot be read. */
  private async ownFabricIndex(nodeId: string, key: string): Promise<number | null> {
    const known = this.ownFabricIndexes.get(key);
    if (known !== undefined) return known;
    try {
      const node = await this.connectionService.connection.request('inventory.get', { params: { nodeId } });
      const own = node.administrators.find((administrator) => administrator.isOwn)?.fabricIndex ?? null;
      if (own !== null) this.ownFabricIndexes.set(key, own);
      return own;
    } catch {
      return null;
    }
  }

  /**
   * Runs `work` after every earlier one of the same node: every writer of a node's ledger row goes through here, so
   * none writes back what another changed since it read the row.
   */
  private queued<T>(node: string, work: () => Promise<T>): Promise<T> {
    const run = (this.nodeQueues.get(node) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    this.nodeQueues.set(node, tail);
    void tail.then(() => {
      if (this.nodeQueues.get(node) === tail) this.nodeQueues.delete(node);
    });
    return run;
  }
}
