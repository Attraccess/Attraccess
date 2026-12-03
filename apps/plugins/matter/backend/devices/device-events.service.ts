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
  compact,
  emptyHealthRow,
  fabricsChangedAudit,
  historyAudit,
  isCommissionedFabrics,
  lockStateChangedAudit,
  latest,
  max,
  parseIcd,
  type PendingAudit,
} from './history-entries';
import { stateKeyFor } from './profile';
import { parseAdministrators } from './views';

/** The state key of DoorLock's LockState attribute (`doorLock.lockState`), the security-relevant external change. */
const LOCK_STATE_KEY = stateKeyFor(0x0101, 0x0000);
/** How often health is re-derived without new reports: silence turns a node stale, then unreachable. */
export const HEALTH_SWEEP_MS = 30_000;
/** At most one audit entry per node and health transition in this window: a flapping link is not a flood. */
export const HEALTH_AUDIT_WINDOW_MS = 15 * 60_000;
/** A remote operation on Attraccess's own fabric this soon after a plugin command is attributed to that command. */
export const OWN_COMMAND_WINDOW_MS = 2 * 60_000;
/** Ledger keys older than this are pruned; later duplicates fall below the per-node event number instead. */
export const DEDUP_RETENTION_MS = 30 * 24 * 60 * 60_000;
const LEDGER_PRUNE_EVERY_MS = 60 * 60_000;
/** Command outcomes that end a command and are recorded in the Actuation History. */
const TERMINAL_OUTCOMES = new Set(['reported', 'failed', 'uncertain']);

/** One unit of work's side effects, released only after its transaction committed. */
type Effects = {
  audits: PendingAudit[];
  events: MatterDeviceEvent[];
  health: { nodeRef: string; state: HealthState; previous: HealthState | null }[];
  reconcile: { trigger: ReconciliationTrigger; nodeRef: string }[];
};
const newEffects = (): Effects => ({ audits: [], events: [], health: [], reconcile: [] });

/** The node (and endpoint) an event names, when it is one the plugin manages. */
type Target = { node: MatterNode; endpoint: MatterEndpoint | null; fabricId: string };

export type DeviceEventStats = { duplicates: number; unknownNode: number; audited: number };

/** Something the stream delivered for this service, already validated against the contract. */
export type DeviceStreamEvent =
  | { type: 'device.event'; payload: DeviceEventPayload; receivedAt: string }
  | { type: 'subscription.report'; payload: NodeHealth; receivedAt: string }
  | { type: 'command.outcome'; payload: CommandOutcomePayload; receivedAt: string }
  /** Only OperationalCredentials CommissionedFabrics: how many administrators (fabrics) the device has. */
  | { type: 'device.state'; payload: DeviceStatePayload; receivedAt: string };

export { isCommissionedFabrics } from './history-entries';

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

  /** Applies stream events in order. Each runs in a transaction of its own; one failing never blocks the others. */
  async ingest(events: readonly DeviceStreamEvent[]): Promise<void> {
    for (const item of events) {
      try {
        if (item.type === 'device.event') await this.ingestEvent(item.payload, item.receivedAt);
        else if (item.type === 'subscription.report') await this.ingestHealth(item.payload, item.receivedAt);
        else if (item.type === 'device.state') await this.ingestCommissionedFabrics(item.payload, item.receivedAt);
        else await this.ingestOutcome(item.payload, item.receivedAt);
      } catch {
        this.context.logger.warn?.(`A Matter ${item.type} event could not be applied.`);
      }
    }
  }

  /**
   * One device event. `recoverFrom` (for recovery reads) bounds what is audited as recovered: events below it happened
   * before the plugin's baseline and were never part of any observed range.
   */
  async ingestEvent(payload: DeviceEventPayload, receivedAt: string, recoverFrom: bigint | null = null): Promise<void> {
    const effects = newEffects();
    await this.storage.transaction(async (tables) => {
      const target = await this.resolve(tables, payload.fabricId, payload.nodeId, payload.endpointId);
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
      const entry = actuationOf(payload, await this.originFacts(tables, target, receivedAt));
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
      await this.writeHealth(tables, target.node, row, receivedAt, effects);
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
    await this.storage.transaction(async (tables) => {
      const target = await this.resolve(tables, report.fabricId, report.nodeId, null);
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
      if ((observationBroke || restarted) && baseline !== null) {
        // Events from here on may be missed until a recovery read fetched them.
        row.recoverFrom ??= (baseline + 1n).toString();
        row.unobservedSince ??= receivedAt;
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
      await this.writeHealth(tables, target.node, row, receivedAt, effects);
      if (restarted) effects.reconcile.push({ trigger: 'node_restarted', nodeRef });
      else if (!wasActive && report.subscriptionActive && row.recoverFrom !== null) {
        effects.reconcile.push({ trigger: 'subscription_reestablished', nodeRef });
      }
    });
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
    await this.storage.transaction(async (tables) => {
      const target = await this.resolve(tables, payload.fabricId as string, payload.nodeId, payload.endpointId);
      if (!target) return void (this.stats.unknownNode += 1);
      const row = await this.healthRow(tables, target.node.id, receivedAt);
      const previous = row.commissionedFabrics;
      if (previous === count) return;
      row.commissionedFabrics = count;
      row.updatedAt = receivedAt;
      await tables.nodeHealth.upsert(row, { conflictOn: ['nodeRef'] });
      if (previous === null) return;
      const live = payload.source === 'subscription_report' && payload.priming !== true;
      effects.audits.push(fabricsChangedAudit(target, payload, previous, live ? 'live' : 'recovered', receivedAt));
      // The device's list of other administrators is read by reconciliation; a recovered change was found by one.
      if (live) effects.reconcile.push({ trigger: 'administrators_changed', nodeRef: target.node.id });
    });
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
      effects.audits.push({
        action: 'matter.command_outcome',
        subject: { type: 'matter.node', ref: node.id },
        outcome: payload.outcome === 'reported' ? 'succeeded' : 'failed',
        details: compact({
          nodeRef: node.id,
          endpointRef: endpoint.id,
          fabricId: fabric?.fabricId,
          nodeId: node.nodeId,
          endpointId: endpoint.endpointId,
          category: 'security',
          origin: 'attraccess_command',
          observation: 'live',
          requestId: payload.requestId,
          outcome: payload.outcome,
          failure: payload.failureCode,
          clusterId: command.clusterId,
          commandId: command.commandId,
          requestedBy: command.requestedBy ?? undefined,
          receivedAt,
        }),
      });
    });
    await this.release(effects);
  }

  // --- recovery support ------------------------------------------------------------------------------------------

  /**
   * Observation broke for every node (the sidecar restarted, the stream lost events): each node with a baseline must
   * recover its events from there.
   */
  async markUnobserved(now: string = new Date().toISOString()): Promise<void> {
    await this.storage.transaction(async ({ nodeHealth }) => {
      for (const row of (await nodeHealth.find({ where: { recoverFrom: null } })) as MatterNodeHealth[]) {
        const last = bigOrNull(row.lastEventNumber);
        if (last === null) continue;
        await nodeHealth.update(
          { nodeRef: row.nodeRef },
          { recoverFrom: (last + 1n).toString(), unobservedSince: row.unobservedSince ?? now, updatedAt: now },
        );
      }
    });
  }

  /** Nodes whose events must be recovered, with the first event number to read. */
  async pendingRecovery(nodeRefs?: readonly string[]): Promise<MatterNodeHealth[]> {
    const rows = (await this.storage.tables.nodeHealth.find({
      where: { recoverFrom: { ne: null }, ...(nodeRefs ? { nodeRef: { in: [...nodeRefs] } } : {}) },
    })) as MatterNodeHealth[];
    return rows;
  }

  /**
   * Ends a recovery: `lostTo` is the last event number the device no longer held (a gap from `recoverFrom` to it),
   * or null when nothing was lost. Exactly one gap entry per lost range, also when the recovery runs again.
   */
  async completeRecovery(
    nodeRef: string,
    lostTo: bigint | null,
    now: string = new Date().toISOString(),
  ): Promise<boolean> {
    const effects = newEffects();
    let gap = false;
    await this.storage.transaction(async (tables) => {
      const row = (await tables.nodeHealth.get(nodeRef)) as MatterNodeHealth | null;
      const from = bigOrNull(row?.recoverFrom);
      if (!row || from === null) return;
      if (lostTo !== null && lostTo >= from) {
        const key = `gap:${nodeRef}:${from}:${lostTo}`;
        if (!(await tables.dedupKeys.get(key))) {
          await tables.dedupKeys.insert({ key, kind: 'gap', nodeRef, createdAt: now });
          const node = await tables.nodes.get(nodeRef);
          const fabric = node ? await tables.fabrics.get(node.fabricRef) : null;
          gap = true;
          effects.audits.push({
            action: 'matter.history_gap',
            subject: { type: 'matter.node', ref: nodeRef },
            details: compact({
              nodeRef,
              fabricId: fabric?.fabricId,
              nodeId: node?.nodeId,
              category: 'security',
              origin: 'unknown',
              observation: 'recovered',
              fromEventNumber: from.toString(),
              toEventNumber: lostTo.toString(),
              unobservedSince: row.unobservedSince ?? undefined,
              receivedAt: now,
            }),
          });
        }
      }
      await tables.nodeHealth.update({ nodeRef }, { recoverFrom: null, unobservedSince: null, updatedAt: now });
    });
    await this.release(effects);
    return gap;
  }

  /** Drops ledger keys past retention. Later duplicates of those events fall below the per-node event number. */
  async pruneLedger(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - DEDUP_RETENTION_MS).toISOString();
    return this.storage.tables.dedupKeys.delete({ createdAt: { lt: cutoff } });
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
    const effects = newEffects();
    const at = new Date(now).toISOString();
    await this.storage.transaction(async (tables) => {
      const rows = (await tables.nodeHealth.find()) as MatterNodeHealth[];
      if (rows.length === 0) return;
      const nodes = await tables.nodes.find({ where: { id: { in: rows.map((row) => row.nodeRef) } } });
      const byId = new Map(nodes.map((node) => [node.id, node as MatterNode]));
      for (const row of rows) {
        const node = byId.get(row.nodeRef);
        if (node) await this.writeHealth(tables, node, row, at, effects);
      }
    });
    await this.release(effects);
  }

  private async healthRow(tables: MatterTables, nodeRef: string, now: string): Promise<MatterNodeHealth> {
    const existing = (await tables.nodeHealth.get(nodeRef)) as MatterNodeHealth | null;
    return existing ?? emptyHealthRow(nodeRef, now);
  }

  /** Stores the row with its health derived again, and queues the transition's signal and audit entry. */
  private async writeHealth(
    tables: MatterTables,
    node: MatterNode,
    row: MatterNodeHealth,
    now: string,
    effects: Effects,
  ): Promise<void> {
    const previous = row.healthState;
    const next = deriveHealth(this.factsOf(node, row), Date.parse(now));
    const changed = next !== previous;
    if (changed) {
      row.healthState = next;
      row.healthSince = now;
      const transition = healthTransition(previous, next);
      if (transition === 'recovered') row.lastRecoveredAt = now;
      // A node Attraccess removes (or removed) going offline is the removal, not a device problem.
      const removing = node.lifecycleState === 'removed' || this.bus.isDeparting(node.id);
      if (transition && !removing && (await this.healthAuditDue(tables, node.id, transition, now))) {
        row.lastHealthAuditAt = now;
        const fabric = await tables.fabrics.get(node.fabricRef);
        effects.audits.push({
          action: 'matter.node_health_changed',
          subject: { type: 'matter.node', ref: node.id },
          details: compact({
            nodeRef: node.id,
            fabricId: fabric?.fabricId,
            nodeId: node.nodeId,
            category: 'operational',
            origin: 'device',
            observation: 'live',
            transition,
            healthState: next,
            previousHealthState: previous,
            reason: row.healthReason ?? undefined,
            fault: row.faultCode ?? undefined,
            receivedAt: now,
          }),
        });
      }
      effects.health.push({ nodeRef: node.id, state: next, previous });
    }
    row.updatedAt = now;
    await tables.nodeHealth.upsert(row, { conflictOn: ['nodeRef'] });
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

  private async originFacts(tables: MatterTables, target: Target, now: string) {
    const own = parseAdministrators(target.node.administrators).find((admin) => admin.isOwn);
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

  /** Events reach claimed, unclaimed and detached nodes of the active fabric the event names. */
  private async resolve(
    tables: MatterTables,
    fabricId: string,
    nodeId: string,
    endpointId: number | null,
  ): Promise<Target | null> {
    const fabric = await tables.fabrics.findOne({ where: { fabricId, status: 'active', retiredAt: null } });
    if (!fabric) return null;
    const node = (await tables.nodes.findOne({
      where: { fabricRef: fabric.id, nodeId, removedAt: null },
    })) as MatterNode | null;
    if (!node || node.lifecycleState === 'archived' || node.lifecycleState === 'removed') return null;
    const endpoint =
      endpointId === null
        ? null
        : ((await tables.endpoints.findOne({
            where: { nodeRef: node.id, endpointId, removedAt: null },
          })) as MatterEndpoint | null);
    return { node, endpoint, fabricId };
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
