import type {
  CommandOutcomePayload,
  DeviceEventPayload,
  DeviceStatePayload,
  NodeHealth,
} from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { ReconciliationTrigger } from '../connection/audit';
import { MatterConnectionService } from '../connection/connection.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage, type MatterTables } from '../plugin-storage/access';
import { actuationOf } from './actuation';
import { DeviceAuditService } from './audit.service';
import { deviceEventId, MatterChangeBus, type EventObservation, type MatterDeviceEvent } from './change-bus';
import type { HealthState, MatterEndpoint, MatterNode, MatterNodeHealth } from './entities';
import { deriveHealth, healthTransition, type HealthFacts } from './health';
import {
  bigOrNull,
  emptyHealthRow,
  fabricsChangedAudit,
  healthAudit,
  historyAudit,
  isCommissionedFabrics,
  lockStateChangedAudit,
  latest,
  max,
  outcomeAudit,
  parseIcd,
  type PendingAudit,
} from './history-entries';
import { stateKeyFor } from './profile';
import { parseAdministrators } from './views';
import {
  completeRecoveryRow,
  markMissedRows,
  markUnobservedRows,
  pruneLedgerRows,
  resolveTarget,
  type Target,
} from './recovery-ledger';

/** The state key of DoorLock's LockState attribute (`doorLock.lockState`), the security-relevant external change. */
const LOCK_STATE_KEY = stateKeyFor(0x0101, 0x0000);
/** How often health is re-derived without new reports: silence turns a node stale, then unreachable. */
export const HEALTH_SWEEP_MS = 30_000;
/** At most one audit entry per node and health transition in this window: a flapping link is not a flood. */
export const HEALTH_AUDIT_WINDOW_MS = 15 * 60_000;
/** A remote operation on Attraccess's own fabric this soon after a plugin command is attributed to that command. */
export const OWN_COMMAND_WINDOW_MS = 2 * 60_000;
const LEDGER_PRUNE_EVERY_MS = 60 * 60_000;
/** Command outcomes that end a command and are recorded in the Actuation History. */
const TERMINAL_OUTCOMES = new Set(['reported', 'failed', 'uncertain']);
const DOOR_LOCK = 0x0101;
/** The columns a health derivation writes; a sweep writes only these, so it never undoes a concurrent report. */
const DERIVED_FIELDS = [
  'healthState',
  'knownHealthState',
  'healthSince',
  'lastRecoveredAt',
  'lastHealthAuditAt',
  'updatedAt',
] as const satisfies readonly (keyof MatterNodeHealth)[];
type HealthField = keyof MatterNodeHealth;

/** One unit of work's side effects, released only after its transaction committed. */
type Effects = {
  audits: PendingAudit[];
  events: MatterDeviceEvent[];
  health: { nodeRef: string; state: HealthState; previous: HealthState | null }[];
  reconcile: { trigger: ReconciliationTrigger; nodeRef: string }[];
};
const newEffects = (): Effects => ({ audits: [], events: [], health: [], reconcile: [] });

export type DeviceEventStats = { duplicates: number; unknownNode: number; audited: number };

/** Something the stream delivered for this service, already validated against the contract. */
export type DeviceStreamEvent =
  | { type: 'device.event'; payload: DeviceEventPayload; receivedAt: string }
  | { type: 'subscription.report'; payload: NodeHealth; receivedAt: string }
  | { type: 'command.outcome'; payload: CommandOutcomePayload; receivedAt: string }
  /** Only OperationalCredentials CommissionedFabrics: how many administrators (fabrics) the device has. */
  | { type: 'device.state'; payload: DeviceStatePayload; receivedAt: string };

/**
 * Device events, node health and the Actuation History (ATT-1004). Every event passes the dedup ledger first, so a
 * replayed stream, a priming report and a recovery read of the same event change nothing twice. Health is derived from
 * the sidecar's subscription reports and time; only the unreachable, faulted and recovered edges are audited, rate
 * limited. Observed actuations are recorded as the system with their origin, never as an Attraccess user.
 */
@Injectable()
export class MatterDeviceEventService implements OnModuleInit, OnModuleDestroy {
  readonly stats: DeviceEventStats = { duplicates: 0, unknownNode: 0, audited: 0 };
  private readonly reconcileHandlers = new Set<(trigger: ReconciliationTrigger, nodeRefs: string[]) => void>();
  private readonly unsubscribe: (() => void)[] = [];
  private sweepTimer: NodeJS.Timeout | undefined;
  private sweeping: Promise<void> | undefined;
  private lastPrune = 0;
  /** Node → the `since` of the sidecar connection its last health report arrived on. */
  private readonly reportedIn = new Map<string, string>();
  /** Node → the `changedAt` of the last `node_restarted` report acted on. */
  private readonly restartsSeen = new Map<string, string>();
  /** Node ID → the tail of its health-row writes (see {@link queued}). */
  private readonly nodeQueues = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
  ) {}

  private get storage() {
    return matterStorage(this.context);
  }

  onModuleInit(): void {
    const subscription = this.bus.externalChanges.subscribe((change) => {
      if (change.stateKey !== LOCK_STATE_KEY) return;
      void this.recordExternalLockChange(change).catch(() =>
        this.context.logger.warn?.('An external lock state change could not be recorded.'),
      );
    });
    this.unsubscribe.push(
      () => subscription.unsubscribe(),
      // Without the sidecar nothing about a node is known: health becomes unknown (never audited) and comes back from
      // the next reports.
      this.connectionService.connection.onStateChange(() => void this.sweep()),
    );
    this.sweepTimer = setInterval(() => void this.sweep(), HEALTH_SWEEP_MS);
    this.sweepTimer.unref?.();
  }

  onModuleDestroy(): void {
    clearInterval(this.sweepTimer);
    for (const stop of this.unsubscribe.splice(0)) stop();
  }

  /** A reconciliation should run: a subscription came back, a node restarted. The ingestion service starts it. */
  onReconcileNeeded(handler: (trigger: ReconciliationTrigger, nodeRefs: string[]) => void): () => void {
    this.reconcileHandlers.add(handler);
    return () => this.reconcileHandlers.delete(handler);
  }

  // --- reads -----------------------------------------------------------------------------------------------------

  async health(nodeRef: string): Promise<MatterNodeHealth | null> {
    return (await this.storage.tables.nodeHealth.get(nodeRef)) as MatterNodeHealth | null;
  }

  async healthOf(nodeRefs: readonly string[]): Promise<Map<string, MatterNodeHealth>> {
    if (nodeRefs.length === 0) return new Map();
    const rows = (await this.storage.tables.nodeHealth.find({
      where: { nodeRef: { in: [...nodeRefs] } },
    })) as MatterNodeHealth[];
    return new Map(rows.map((row) => [row.nodeRef, row]));
  }

  // --- ingestion -------------------------------------------------------------------------------------------------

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
        else if (item.type === 'device.state') await this.ingestCommissionedFabrics(item.payload, item.receivedAt);
        else await this.ingestOutcome(item.payload, item.receivedAt);
      } catch {
        failed.push(item);
        this.context.logger.warn?.(`A Matter ${item.type} event could not be applied.`);
      }
    }
    return failed;
  }

  /**
   * One device event. `recoverFrom` (for recovery reads) bounds what is audited as recovered: events below it happened
   * before the plugin's baseline and were never part of any observed range.
   */
  ingestEvent(payload: DeviceEventPayload, receivedAt: string, recoverFrom: bigint | null = null): Promise<void> {
    return this.queued(payload.nodeId, () => this.applyEvent(payload, receivedAt, recoverFrom));
  }

  private async applyEvent(payload: DeviceEventPayload, receivedAt: string, recoverFrom: bigint | null): Promise<void> {
    const effects = newEffects();
    await this.storage.transaction(async (tables) => {
      const target = await resolveTarget(tables, payload.fabricId, payload.nodeId, payload.endpointId);
      if (!target) return void (this.stats.unknownNode += 1);
      const id = deviceEventId(payload);
      if (await tables.dedupKeys.get(id)) return void (this.stats.duplicates += 1);
      await tables.dedupKeys.insert({ key: id, kind: 'event', nodeRef: target.node.id, createdAt: receivedAt });
      const row = await this.healthRow(tables, target.node.id, receivedAt);
      const number = BigInt(payload.eventNumber);
      const last = bigOrNull(row.lastEventNumber);
      const observation: EventObservation =
        payload.source === 'read' ? 'recovered' : payload.priming ? 'priming' : 'live';
      // Live events were watched as they happened. A priming or recovered one is history only when it lies in a range
      // the plugin was observing before: above its baseline, and for a recovery inside the range it lost.
      const auditable =
        observation === 'live' ||
        (last !== null && number > last && (recoverFrom === null || number >= recoverFrom)) ||
        (observation === 'recovered' && recoverFrom !== null && number >= recoverFrom);
      row.lastEventNumber = max(last, number).toString();
      row.lastContactAt = latest(row.lastContactAt, receivedAt);
      const entry = actuationOf(payload, await this.originFacts(tables, target, payload.clusterId, receivedAt));
      if (entry?.fault) {
        if ('set' in entry.fault) {
          row.faultCode = entry.fault.set;
          row.faultAt = payload.deviceTimestamp ?? receivedAt;
        } else if (row.faultCode) {
          row.faultCode = null;
          row.faultAt = null;
        }
      }
      // The event's entry before the health edge it caused (a jam, then faulted).
      // Leaving the fabric during Attraccess's own removal is the removal, which the audit log already records.
      const ownRemoval = entry?.details.change === 'node_left' && this.bus.isDeparting(target.node.id);
      if (entry && auditable && !ownRemoval) {
        effects.audits.push(historyAudit(entry, target, payload, observation, receivedAt));
      }
      await this.writeHealth(tables, target.node, row, receivedAt, effects, [
        'lastEventNumber',
        'lastContactAt',
        'faultCode',
        'faultAt',
      ]);
      effects.events.push({
        id,
        nodeRef: target.node.id,
        endpointRef: target.endpoint?.id ?? null,
        observation,
        event: payload,
      });
    });
    await this.release(effects);
  }

  /** The sidecar's report of a node's subscription health. */
  async ingestHealth(report: NodeHealth, receivedAt: string): Promise<void> {
    const effects = newEffects();
    await this.queued(report.nodeId, () =>
      this.storage.transaction(async (tables) => {
        const target = await resolveTarget(tables, report.fabricId, report.nodeId, null);
        if (!target) return void (this.stats.unknownNode += 1);
        const nodeRef = target.node.id;
        const row = await this.healthRow(tables, nodeRef, receivedAt);
        const wasActive = row.subscriptionActive === true;
        const baseline = bigOrNull(row.lastEventNumber) ?? bigOrNull(report.maxEventNumber);
        const observationBroke = wasActive && !report.subscriptionActive;
        // The sidecar keeps the reason until the next one, so later reports and every snapshot repeat it: a restart is
        // the same restart while its `changedAt` is the same.
        const restarted = report.reason === 'node_restarted' && this.restartsSeen.get(nodeRef) !== report.changedAt;
        if (restarted) this.restartsSeen.set(nodeRef, report.changedAt);
        const marks: HealthField[] = [];
        if ((observationBroke || restarted) && baseline !== null && row.recoverFrom === null) {
          // Events from here on may be missed until a recovery read fetched them. Written only when set here, so a
          // report never puts back a mark a recovery has just cleared.
          row.recoverFrom = (baseline + 1n).toString();
          row.unobservedSince ??= receivedAt;
          marks.push('recoverFrom', 'unobservedSince');
        }
        row.connectionState = report.connectionState;
        row.subscriptionActive = report.subscriptionActive;
        // Without a subscription the sidecar knows no interval: the last negotiated one still says how long this
        // device may be silent, so the window does not grow to the default while it is lost.
        row.maxIntervalSec = report.maxIntervalSec ?? row.maxIntervalSec;
        row.intermittent = report.intermittent;
        row.icd = report.icd === null ? (row.icd ?? null) : JSON.stringify(report.icd);
        row.healthReason = report.reason;
        row.lastContactAt = latest(row.lastContactAt, report.lastAliveAt, report.lastReportAt);
        this.markReported(nodeRef);
        await this.writeHealth(tables, target.node, row, receivedAt, effects, [
          ...marks,
          'connectionState',
          'subscriptionActive',
          'maxIntervalSec',
          'intermittent',
          'icd',
          'healthReason',
          'lastContactAt',
        ]);
        if (restarted) effects.reconcile.push({ trigger: 'node_restarted', nodeRef });
        else if (!wasActive && report.subscriptionActive && row.recoverFrom !== null) {
          effects.reconcile.push({ trigger: 'subscription_reestablished', nodeRef });
        }
      }),
    );
    await this.release(effects);
  }

  /**
   * The device's number of fabrics changed: another ecosystem was given access (a share) or lost it. Only Attraccess's
   * own fabric is visible to it, so this count is the one sign of other administrators in the subscription data. The
   * first value seen is the baseline; a value found by a priming report or snapshot is a change nobody watched and is
   * recorded as recovered.
   */
  async ingestCommissionedFabrics(payload: DeviceStatePayload, receivedAt: string): Promise<void> {
    if (!isCommissionedFabrics(payload) || typeof payload.value !== 'number' || payload.fabricId === undefined) return;
    const count = payload.value;
    const effects = newEffects();
    await this.queued(payload.nodeId, () =>
      this.storage.transaction(async (tables) => {
        const target = await resolveTarget(tables, payload.fabricId as string, payload.nodeId, payload.endpointId);
        if (!target) return void (this.stats.unknownNode += 1);
        const row = await this.healthRow(tables, target.node.id, receivedAt);
        const previous = row.commissionedFabrics;
        if (previous === count) return;
        row.commissionedFabrics = count;
        row.updatedAt = receivedAt;
        await tables.nodeHealth.upsert(row, { conflictOn: ['nodeRef'], update: ['commissionedFabrics', 'updatedAt'] });
        if (previous === null) return;
        const live = payload.source === 'subscription_report' && payload.priming !== true;
        effects.audits.push(fabricsChangedAudit(target, payload, previous, live ? 'live' : 'recovered', receivedAt));
        // The device's list of other administrators is read by reconciliation; a recovered change was found by one.
        if (live) effects.reconcile.push({ trigger: 'administrators_changed', nodeRef: target.node.id });
      }),
    );
    await this.release(effects);
  }

  /** A command's outcome: one history entry per request and outcome, attributed to the system with the requester. */
  async ingestOutcome(payload: CommandOutcomePayload, receivedAt: string): Promise<void> {
    if (!TERMINAL_OUTCOMES.has(payload.outcome)) return;
    const effects = newEffects();
    await this.storage.transaction(async (tables) => {
      const command = await tables.commands.get(payload.requestId);
      if (!command) return;
      const endpoint = await tables.endpoints.get(command.endpointRef);
      const node = endpoint ? await tables.nodes.get(endpoint.nodeRef) : null;
      if (!endpoint || !node) return;
      const key = `outcome:${payload.requestId}:${payload.outcome}`;
      if (await tables.dedupKeys.get(key)) return void (this.stats.duplicates += 1);
      await tables.dedupKeys.insert({ key, kind: 'outcome', nodeRef: node.id, createdAt: receivedAt });
      const fabric = await tables.fabrics.get(node.fabricRef);
      effects.audits.push(
        outcomeAudit(node as MatterNode, endpoint as MatterEndpoint, fabric?.fabricId, command, payload, receivedAt),
      );
    });
    await this.release(effects);
  }

  // --- recovery support ------------------------------------------------------------------------------------------

  /**
   * Observation broke for every node (the sidecar restarted, the stream lost events): each node with a baseline must
   * recover its events from there.
   */
  async markUnobserved(now: string = new Date().toISOString()): Promise<void> {
    await this.storage.transaction((tables) => markUnobservedRows(tables, now));
  }

  /**
   * These events reached the plugin but could not be applied (a full queue, a failed write): each node recovers from
   * the lowest of them, so the recovery read fetches them again.
   */
  async markMissed(events: readonly DeviceEventPayload[], now: string = new Date().toISOString()): Promise<void> {
    const byNode = new Map<string, DeviceEventPayload[]>();
    for (const event of events) byNode.set(event.nodeId, [...(byNode.get(event.nodeId) ?? []), event]);
    for (const [nodeId, missed] of byNode) {
      await this.queued(nodeId, () => this.storage.transaction((tables) => markMissedRows(tables, missed, now)));
    }
  }

  /** Nodes whose events must be recovered, with the first event number to read. */
  async pendingRecovery(nodeRefs?: readonly string[]): Promise<MatterNodeHealth[]> {
    return (await this.storage.tables.nodeHealth.find({
      where: { recoverFrom: { ne: null }, ...(nodeRefs ? { nodeRef: { in: [...nodeRefs] } } : {}) },
    })) as MatterNodeHealth[];
  }

  /**
   * Ends a recovery: `lostTo` is the last event number the device no longer held (a gap from `recoverFrom` to it),
   * or null when nothing was lost. Exactly one gap entry per lost range, also when the recovery runs again.
   * `continueFrom` keeps the node pending from there (the read stopped after its last page).
   */
  async completeRecovery(
    nodeRef: string,
    lostTo: bigint | null,
    now: string = new Date().toISOString(),
    continueFrom: bigint | null = null,
  ): Promise<boolean> {
    const node = await this.storage.tables.nodes.get(nodeRef);
    const gap = await this.queued(node?.nodeId ?? nodeRef, () =>
      this.storage.transaction((tables) => completeRecoveryRow(tables, nodeRef, { lostTo, continueFrom }, now)),
    );
    await this.release({ ...newEffects(), audits: gap ? [gap] : [] });
    return gap !== null;
  }

  /** Drops ledger keys past retention: event keys after two days, the rest after thirty. */
  pruneLedger(now: Date = new Date()): Promise<number> {
    return pruneLedgerRows(this.storage.tables, now);
  }

  // --- health ----------------------------------------------------------------------------------------------------

  /** Re-derives every node's health: time alone turns silence into stale and unreachable. Single-flight. */
  sweep(now: number = Date.now()): Promise<void> {
    this.sweeping ??= this.sweepOnce(now)
      .catch(() => this.context.logger.debug?.('The Matter health sweep failed.'))
      .finally(() => {
        this.sweeping = undefined;
      });
    return this.sweeping;
  }

  private async sweepOnce(now: number): Promise<void> {
    if (now - this.lastPrune >= LEDGER_PRUNE_EVERY_MS) {
      this.lastPrune = now;
      await this.pruneLedger(new Date(now));
    }
    const at = new Date(now).toISOString();
    const { tables } = this.storage;
    const rows = (await tables.nodeHealth.find()) as MatterNodeHealth[];
    if (rows.length === 0) return;
    const nodes = await tables.nodes.find({ where: { id: { in: rows.map((row) => row.nodeRef) } } });
    const byId = new Map(nodes.map((node) => [node.id, node as MatterNode]));
    for (const row of rows) {
      const node = byId.get(row.nodeRef);
      // Only a node whose health time alone changed is written, each in a transaction of its own that reads the row
      // again: a report that landed since the read above is never undone, and an unchanged fleet writes nothing.
      if (!node || deriveHealth(this.factsOf(node, row), now) === row.healthState) continue;
      const effects = newEffects();
      await this.queued(node.nodeId, () =>
        this.storage.transaction(async (scoped) => {
          const fresh = (await scoped.nodeHealth.get(row.nodeRef)) as MatterNodeHealth | null;
          if (fresh) await this.writeHealth(scoped, node, fresh, at, effects, []);
        }),
      );
      await this.release(effects);
    }
  }

  private async healthRow(tables: MatterTables, nodeRef: string, now: string): Promise<MatterNodeHealth> {
    const existing = (await tables.nodeHealth.get(nodeRef)) as MatterNodeHealth | null;
    return existing ?? emptyHealthRow(nodeRef, now);
  }

  /**
   * Stores the row with its health derived again, and queues the transition's signal and audit entry. Only `fields`
   * (what the caller changed) and the derived columns are written, so concurrent writers of other columns (a report,
   * a recovery) are never overwritten with what this one read.
   */
  private async writeHealth(
    tables: MatterTables,
    node: MatterNode,
    row: MatterNodeHealth,
    now: string,
    effects: Effects,
    fields: readonly HealthField[],
  ): Promise<void> {
    const previous = row.healthState;
    const next = deriveHealth(this.factsOf(node, row), Date.parse(now));
    const changed = next !== previous;
    if (changed) {
      row.healthState = next;
      row.healthSince = now;
      // Judged against the last known state: an outage of the sidecar (unknown) neither hides nor repeats an edge.
      const known = row.knownHealthState ?? (previous === 'unknown' ? null : previous);
      const transition = healthTransition(known, next);
      if (next !== 'unknown') row.knownHealthState = next;
      if (transition === 'recovered') row.lastRecoveredAt = now;
      // A node Attraccess removes (or removed) going offline is the removal, not a device problem.
      const removing = node.lifecycleState === 'removed' || this.bus.isDeparting(node.id);
      if (transition && !removing && (await this.healthAuditDue(tables, node.id, transition, now))) {
        row.lastHealthAuditAt = now;
        const fabric = await tables.fabrics.get(node.fabricRef);
        effects.audits.push(healthAudit(node, fabric?.fabricId, row, { transition, next, previous: known }, now));
      }
      effects.health.push({ nodeRef: node.id, state: next, previous });
    }
    row.updatedAt = now;
    // The derived columns only when they changed: an unchanged health never overwrites what a writer before it stored.
    await tables.nodeHealth.upsert(row, {
      conflictOn: ['nodeRef'],
      update: changed ? [...fields, ...DERIVED_FIELDS] : [...fields, 'updatedAt'],
    });
  }

  /**
   * Runs `work` after every earlier one of the same node: every writer of a node's health row (events, reports, the
   * sweep, recovery marks) goes through here, so none of them writes back what another changed since it read the row.
   * Keyed by node ID, which the stream names before the node is resolved.
   */
  private queued<T>(nodeId: string, work: () => Promise<T>): Promise<T> {
    const key = `node:${nodeId}`;
    const run = (this.nodeQueues.get(key) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    this.nodeQueues.set(key, tail);
    void tail.then(() => {
      if (this.nodeQueues.get(key) === tail) this.nodeQueues.delete(key);
    });
    return run;
  }

  /** One entry per node and transition in each window, also across restarts: the window's key is in the ledger. */
  private async healthAuditDue(tables: MatterTables, nodeRef: string, transition: string, now: string) {
    const bucket = Math.floor(Date.parse(now) / HEALTH_AUDIT_WINDOW_MS);
    const key = `health:${nodeRef}:${transition}:${bucket}`;
    if (await tables.dedupKeys.get(key)) return false;
    await tables.dedupKeys.insert({ key, kind: 'health', nodeRef, createdAt: now });
    return true;
  }

  /** Remembers that the sidecar reported on the node during the current connection. */
  private markReported(nodeRef: string): void {
    const status = this.connectionService.connection.status();
    if (status.state === 'connected') this.reportedIn.set(nodeRef, status.since);
  }

  private factsOf(node: MatterNode, row: MatterNodeHealth): HealthFacts {
    const status = this.connectionService.connection.status();
    // Facts stored before this connection (a plugin restart, a sidecar outage) say nothing about now: the plugin's
    // own downtime is not the device's silence. Until the sidecar reports again (its snapshot follows every connect),
    // the node's health is unknown.
    const current = this.reportedIn.get(node.id) === status.since;
    return {
      lifecycleState: node.lifecycleState,
      sidecarConnected: status.state === 'connected',
      report:
        !current || row.connectionState === null || row.subscriptionActive === null
          ? null
          : {
              connectionState: row.connectionState as NodeHealth['connectionState'],
              subscriptionActive: row.subscriptionActive,
              maxIntervalSec: row.maxIntervalSec,
              intermittent: row.intermittent === true,
              icd: parseIcd(row.icd),
            },
      lastContactAt: row.lastContactAt,
      faultCode: row.faultCode,
      reason: row.healthReason as HealthFacts['reason'],
    };
  }

  // --- helpers ---------------------------------------------------------------------------------------------------

  private async recordExternalLockChange(change: {
    nodeRef: string;
    endpointRef: string;
    value: unknown;
    previousValue: unknown;
    observedAt: string;
  }): Promise<void> {
    const { tables } = this.storage;
    const node = await tables.nodes.get(change.nodeRef);
    const endpoint = await tables.endpoints.get(change.endpointRef);
    if (!node || !endpoint) return;
    const fabric = await tables.fabrics.get(node.fabricRef);
    const audit = lockStateChangedAudit(node, endpoint, fabric?.fabricId, change);
    await this.release({ ...newEffects(), audits: [audit] });
  }

  /** Only a lock operation asks whether a plugin command explains it; other events skip those two queries. */
  private async originFacts(tables: MatterTables, target: Target, clusterId: number, now: string) {
    const own = parseAdministrators(target.node.administrators).find((admin) => admin.isOwn);
    if (clusterId !== DOOR_LOCK) return { ownFabricIndex: own?.fabricIndex ?? null, ownCommandRecent: false };
    const since = new Date(Date.parse(now) - OWN_COMMAND_WINDOW_MS).toISOString();
    const endpoints = await tables.endpoints.find({ where: { nodeRef: target.node.id } });
    const recent =
      endpoints.length > 0 &&
      (await tables.commands.count({
        endpointRef: { in: endpoints.map((endpoint) => endpoint.id) },
        requestedAt: { gte: since },
      })) > 0;
    return { ownFabricIndex: own?.fabricIndex ?? null, ownCommandRecent: recent };
  }

  /** After the commit: audit entries (a separate store), then the bus. */
  private async release(effects: Effects): Promise<void> {
    const touched = new Set<string>();
    for (const entry of effects.audits) {
      await this.audit.record(entry.action, null, entry.subject, entry.details, entry.outcome);
      this.stats.audited += 1;
      touched.add(entry.subject.ref);
    }
    if (touched.size > 0) this.bus.historyChanged(touched);
    for (const change of effects.health) this.bus.healthChanged(change);
    for (const event of effects.events) this.bus.deviceEvent(event);
    const byTrigger = new Map<ReconciliationTrigger, string[]>();
    for (const { trigger, nodeRef } of effects.reconcile) {
      byTrigger.set(trigger, [...(byTrigger.get(trigger) ?? []), nodeRef]);
    }
    for (const [trigger, nodeRefs] of byTrigger) {
      for (const handler of this.reconcileHandlers) handler(trigger, nodeRefs);
    }
  }
}
