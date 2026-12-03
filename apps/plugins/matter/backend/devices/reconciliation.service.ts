import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SidecarClientError } from '../client/errors';
import type { SidecarConnection } from '../client/connection';
import type { ReconciliationTrigger } from '../connection/audit';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterFabricGuard } from '../fabric/guard';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage, type MatterTables } from '../plugin-storage/access';
import { DeviceAuditService, type AuditActor, type AuditBy, type DeviceAuditSubject } from './audit.service';
import { MatterChangeBus } from './change-bus';
import { pruneCommands } from './commands';
import { MatterRecoveryService, type RecoveryResult } from './recovery.service';
import {
  RECONCILIATION_ROW_ID,
  type DetachedReason,
  type MatterFabric,
  type MatterNode,
  type MatterReconciliationStatus,
  type ReconciliationResult,
} from './entities';
import type { NodeListView } from './sidecar-types';
import {
  findLive,
  identityOf,
  newCounters,
  newObservations,
  reattachedState,
  syncNode,
  totalChanges,
  type Counters,
  type Observations,
} from './sync';

export type ReconciliationSummary = {
  /** Why nothing was applied, for the skipped and failed results. */
  reason?: string;
  changes: Counters;
  changeCount: number;
  observed: Observations;
  nodesListed: number;
  /** What started the run; several triggers that coalesced into one run are all listed. */
  triggers?: ReconciliationTrigger[];
  /** Snapshot values applied and events recovered after the inventory (ATT-1004). */
  recovery?: RecoveryResult;
};

export type ReconciliationStatusView = {
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastResult: ReconciliationResult | null;
  lastSummary: ReconciliationSummary | null;
  sidecarFabricId: string | null;
  lastTrigger: ReconciliationTrigger | null;
};

type PendingAudit = { action: string; subject: DeviceAuditSubject; details: Record<string, string | number | boolean> };

export type ReconciliationOptions = {
  /**
   * Run although the plugin is in recovery. Only for the run an administrator's recovery choice starts: any other run
   * would apply the sidecar's view (and detach nodes) before the administrator decided.
   */
  allowInRecovery?: boolean;
  /** Why the run starts. Defaults to `manual` for an administrator and `connect` otherwise. */
  trigger?: ReconciliationTrigger;
  /** The nodes the trigger concerns (a subscription that came back); the inventory is reconciled in full anyway. */
  nodeRefs?: readonly string[];
};

/** Triggers worth an operational history entry even when the run changed nothing. */
const NOTABLE_TRIGGERS: ReadonlySet<ReconciliationTrigger> = new Set([
  'sidecar_restart',
  'missed_sequence',
  'fabric_mismatch',
]);

/** The part of the connection reconciliation needs; `SidecarConnection` satisfies it. */
export type InventorySource = Pick<SidecarConnection, 'request' | 'status'>;

const SKIPPED_CODES = new Set([
  'unsupported_capability',
  'sidecar_unavailable',
  'incompatible_release',
  'unauthorized',
]);

/**
 * Reconciles the plugin's node records with the sidecar. The sidecar is authoritative for fabric membership; this
 * service never writes to it and never touches editable metadata. It changes anything only on an authoritative
 * inventory, so a degraded or partial answer cannot detach the fleet. Runs are idempotent and single-flight.
 */
@Injectable()
export class MatterReconciliationService {
  private current: Promise<ReconciliationStatusView> | undefined;
  private queued: Promise<ReconciliationStatusView> | undefined;
  /** The administrator of the newest manual trigger that joined the queued run; null when only automatic ones did. */
  private queuedPrincipal: AuditBy = null;
  /** Whether a trigger that joined the queued run allowed it to run in recovery. */
  private queuedAllowInRecovery = false;
  private queuedTriggers = new Set<ReconciliationTrigger>();
  /** Nodes the queued run's triggers concern; null when one of them concerns every node. */
  private queuedNodeRefs: Set<string> | null = new Set();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterFabricGuard) private readonly guard: MatterFabricGuard,
    @Inject(MatterChangeBus) private readonly changes: MatterChangeBus,
    @Optional() @Inject(MatterRecoveryService) private readonly recovery?: MatterRecoveryService,
  ) {}

  private get source(): InventorySource {
    return this.connectionService.connection;
  }

  async status(): Promise<ReconciliationStatusView> {
    return viewOf(await matterStorage(this.context).tables.reconciliationStatus.get(RECONCILIATION_ROW_ID));
  }

  /**
   * Starts a run. A trigger that arrives during a run does not start a second one in parallel: all of them coalesce
   * into one follow-up run that starts when the current one ends.
   */
  request(by: AuditBy = null, options: ReconciliationOptions = {}): Promise<ReconciliationStatusView> {
    if (!this.current) return this.start(by, options, [triggerOf(by, options)]);
    if (by) this.queuedPrincipal = by;
    // The run a recovery choice asked for must not lose its permission by joining the queue.
    if (options.allowInRecovery) this.queuedAllowInRecovery = true;
    this.queuedTriggers.add(triggerOf(by, options));
    if (!options.nodeRefs) this.queuedNodeRefs = null;
    else if (this.queuedNodeRefs) for (const ref of options.nodeRefs) this.queuedNodeRefs.add(ref);
    this.queued ??= this.current
      .catch(() => undefined)
      .then(() => {
        const queuedPrincipal = this.queuedPrincipal;
        const allowInRecovery = this.queuedAllowInRecovery;
        const triggers = [...this.queuedTriggers];
        const nodeRefs = this.queuedNodeRefs;
        this.queued = undefined;
        this.queuedPrincipal = null;
        this.queuedAllowInRecovery = false;
        this.queuedTriggers = new Set();
        this.queuedNodeRefs = new Set();
        return this.start(
          queuedPrincipal,
          { allowInRecovery, nodeRefs: nodeRefs ? [...nodeRefs] : undefined },
          triggers,
        );
      });
    return this.queued;
  }

  /** Runs now; a run that is already going is waited for by the queued one, never doubled. */
  private start(
    by: AuditBy,
    options: ReconciliationOptions,
    triggers: ReconciliationTrigger[],
  ): Promise<ReconciliationStatusView> {
    if (this.current) return this.request(by, { ...options, trigger: primaryTrigger(triggers) });
    this.current = this.execute(by, options, triggers).finally(() => {
      this.current = undefined;
    });
    return this.current;
  }

  private async execute(
    by: AuditBy,
    options: ReconciliationOptions,
    triggers: ReconciliationTrigger[],
  ): Promise<ReconciliationStatusView> {
    const trigger = primaryTrigger(triggers);
    const startedAt = new Date().toISOString();
    let result: ReconciliationResult;
    let summary: ReconciliationSummary = emptySummary();
    let fabricId: string | null = null;
    const audits: PendingAudit[] = [];
    try {
      const outcome = await this.run(audits, options.allowInRecovery === true);
      result = outcome.result;
      summary = outcome.summary;
      fabricId = outcome.fabricId;
      if (result === 'applied' && this.recovery) {
        try {
          summary.recovery = await this.recovery.recover(trigger, options.nodeRefs);
        } catch {
          // The inventory is applied; the values and events are fetched again on the next run.
          this.context.logger.warn?.('Recovering Matter state and events after reconciliation failed.');
        }
      }
    } catch (error) {
      result = 'failed';
      summary = { ...emptySummary(), reason: error instanceof Error ? error.name : 'error' };
      this.context.logger.warn?.('Matter reconciliation failed.');
      audits.length = 0;
    }
    // A mismatch found on the way is what the run is recorded under.
    if (audits.some((entry) => entry.action === 'matter.fabric_mismatch_detected')) triggers.push('fabric_mismatch');
    const recordedTrigger = primaryTrigger(triggers);
    summary.triggers = triggers;
    await matterStorage(this.context).transaction(async ({ reconciliationStatus }) => {
      const previous = await reconciliationStatus.get(RECONCILIATION_ROW_ID);
      await reconciliationStatus.upsert(
        {
          id: RECONCILIATION_ROW_ID,
          lastStartedAt: startedAt,
          lastFinishedAt: new Date().toISOString(),
          lastResult: result,
          lastSummary: JSON.stringify(summary),
          // A skipped run did not learn the fabric: keep what the last applied run saw.
          sidecarFabricId: result === 'applied' ? fabricId : (previous?.sidecarFabricId ?? null),
          lastTrigger: recordedTrigger,
        },
        { conflictOn: ['id'] },
      );
    });
    // After every finished run, also one that changed nothing, was skipped or failed: the device views follow its
    // changes, and the reconciliation status and outcome (read over REST on the refetch) changed in any case.
    this.changes.inventoryChanged();
    // After the commit and never inside it: the audit store is a separate database.
    // One operation ID for the run's entries; an automatic run is recorded as the system, never as a user.
    const actor: AuditActor = this.audit.actorOf(by);
    const initiator = actor.system ? 'system' : 'administrator';
    for (const entry of audits) {
      await this.audit.record(entry.action, actor, entry.subject, { ...entry.details, initiator });
    }
    await this.recordRun(actor, initiator, recordedTrigger, result, summary, fabricId);
    return this.status();
  }

  private async run(
    audits: PendingAudit[],
    allowInRecovery: boolean,
  ): Promise<{ result: ReconciliationResult; summary: ReconciliationSummary; fabricId: string | null }> {
    const skipped = (reason: string, result: ReconciliationResult = 'skipped_unavailable') => ({
      result,
      summary: { ...emptySummary(), reason },
      fabricId: null,
    });
    const status = this.source.status();
    if (status.state !== 'connected') return skipped(status.reason ?? status.state);
    const blockedAtStart = this.blocked(allowInRecovery);
    if (blockedAtStart) return skipped(blockedAtStart);
    const epoch = this.guard.epoch;
    const inventory = status.capabilities?.capabilities.find((entry) => entry.family === 'inventory');
    if (inventory && !inventory.available) return skipped('unsupported_capability');

    let list: NodeListView;
    try {
      list = await this.source.request('inventory.list');
    } catch (error) {
      if (error instanceof SidecarClientError) {
        if (SKIPPED_CODES.has(error.code) || error.kind === 'unavailable') return skipped(error.code);
        return { ...skipped(error.code, 'failed') };
      }
      throw error;
    }
    if (!list.authoritative) return skipped('not_authoritative', 'skipped_non_authoritative');

    const summary = emptySummary();
    summary.nodesListed = list.nodes.length;
    const blocked = await matterStorage(this.context).transaction(async (tables) => {
      // A restore ran (or is running) since the inventory was read: it replaced the tables this list was meant for.
      // Recovery may also have been entered meanwhile.
      const reason = this.guard.epoch !== epoch ? 'restore_in_progress' : this.blocked(allowInRecovery);
      if (reason) return reason;
      const now = new Date();
      await this.apply(tables, list, summary, audits, now.toISOString());
      await pruneCommands(tables, now);
      return null;
    });
    if (blocked) return skipped(blocked);
    summary.changeCount = totalChanges(summary.changes);
    return { result: 'applied', summary, fabricId: list.fabricId };
  }

  /**
   * One operational history entry for a run that mattered: it failed, recovered events or found a gap, or a notable
   * trigger (sidecar restart, missed events, fabric mismatch) started it. Routine runs are not recorded, so a
   * reconnecting sidecar does not flood the history; the lifecycle entries already describe the records it changed.
   */
  private async recordRun(
    actor: AuditActor,
    initiator: string,
    trigger: ReconciliationTrigger,
    result: ReconciliationResult,
    summary: ReconciliationSummary,
    fabricId: string | null,
  ): Promise<void> {
    const recovery = summary.recovery;
    const notable =
      result === 'failed' ||
      (result === 'applied' &&
        ((recovery?.eventsRecovered ?? 0) > 0 || (recovery?.gaps ?? 0) > 0 || NOTABLE_TRIGGERS.has(trigger)));
    if (!notable || fabricId === null) return;
    const fabric = await matterStorage(this.context).tables.fabrics.findOne({ where: { fabricId, retiredAt: null } });
    if (!fabric) return;
    await this.audit.record(
      'matter.reconciliation_run',
      actor,
      { type: 'matter.fabric', ref: fabric.id },
      {
        initiator,
        category: 'operational',
        trigger,
        result,
        changeCount: summary.changeCount,
        eventsRecovered: recovery?.eventsRecovered ?? 0,
        gaps: recovery?.gaps ?? 0,
        pending: recovery?.pending ?? 0,
      },
      result === 'failed' ? 'failed' : 'succeeded',
    );
  }

  /** Why the plugin's records must not follow the sidecar right now, if anything stops it. */
  private blocked(allowInRecovery: boolean): 'restore_in_progress' | 'recovery_required' | null {
    if (this.guard.restoring) return 'restore_in_progress';
    if (this.guard.recoveryRequired && !allowInRecovery) return 'recovery_required';
    return null;
  }

  private async apply(
    tables: MatterTables,
    list: NodeListView,
    summary: ReconciliationSummary,
    audits: PendingAudit[],
    now: string,
  ): Promise<void> {
    const { changes: counters, observed } = summary;
    const { fabrics, nodes } = tables;
    const activeFabrics = await fabrics.find({ where: { status: 'active', retiredAt: null } });

    const fabricIdOf = new Map<string, string>();
    const detach = async (node: MatterNode, reason: DetachedReason) => {
      node.lifecycleState = 'detached';
      node.detachedReason = reason;
      node.detachedAt = now;
      node.updatedAt = now;
      await nodes.update(
        { id: node.id },
        { lifecycleState: 'detached', detachedReason: reason, detachedAt: now, updatedAt: now },
      );
      counters.nodesDetached += 1;
      audits.push({
        action: 'matter.node_detached',
        subject: { type: 'matter.node', ref: node.id },
        details: { nodeRef: node.id, fabricId: fabricIdOf.get(node.fabricRef) ?? '0', nodeId: node.nodeId, reason },
      });
    };
    const liveOf = async (fabricRef: string) => findLive(nodes, 'fabricRef', fabricRef);
    const detachableIn = async (fabricRef: string) =>
      (await liveOf(fabricRef)).filter((n) => n.lifecycleState === 'claimed' || n.lifecycleState === 'unclaimed');

    for (const fabric of await fabrics.find()) fabricIdOf.set(fabric.id, fabric.fabricId);

    // The sidecar has no fabric: everything it once listed is gone from its point of view.
    if (list.fabricId === null) {
      for (const fabric of activeFabrics) {
        fabric.status = 'absent';
        await fabrics.update({ id: fabric.id }, { status: 'absent' });
        counters.fabricsChanged += 1;
        for (const node of await detachableIn(fabric.id)) await detach(node, 'fabric_absent');
      }
      return;
    }

    let fabric = await fabrics.findOne({ where: { fabricId: list.fabricId, retiredAt: null } });
    if (!fabric) {
      fabric = {
        id: randomUUID(),
        fabricId: list.fabricId,
        label: null,
        firstSeenAt: now,
        lastSeenAt: now,
        status: 'active',
        retiredAt: null,
        fabricGeneration: null,
        storageInstanceId: null,
        rootCertFingerprint: null,
        recordedAt: null,
      };
      await fabrics.insert(fabric);
      fabricIdOf.set(fabric.id, fabric.fabricId);
      counters.fabricsChanged += 1;
    } else if (fabric.status !== 'active') {
      fabric.status = 'active';
      fabric.lastSeenAt = now;
      await fabrics.update({ id: fabric.id }, { status: 'active', lastSeenAt: now });
      counters.fabricsChanged += 1;
    }

    // A different fabric was active before: the database was restored from another time or the sidecar storage was
    // replaced. The old fabric's nodes are detached and never matched to the new fabric's nodes automatically.
    const mismatches: { fabric: MatterFabric; detached: number }[] = [];
    for (const other of activeFabrics.filter((candidate) => candidate.id !== fabric.id)) {
      other.status = 'absent';
      await fabrics.update({ id: other.id }, { status: 'absent' });
      counters.fabricsChanged += 1;
      const stale = await detachableIn(other.id);
      for (const node of stale) await detach(node, 'fabric_mismatch');
      mismatches.push({ fabric: other, detached: stale.length });
    }
    // A wiped sidecar first comes up without a fabric (nodes detached with `fabric_absent`) and only then with a new
    // one. That is the same restore mismatch: those nodes must not come back by themselves if their fabric returns.
    const absentSince = await nodes.find({
      where: {
        fabricRef: { ne: fabric.id },
        removedAt: null,
        lifecycleState: 'detached',
        detachedReason: 'fabric_absent',
      },
    });
    const byFabric = new Map<string, MatterNode[]>();
    for (const node of absentSince) byFabric.set(node.fabricRef, [...(byFabric.get(node.fabricRef) ?? []), node]);
    for (const [fabricRef, stranded] of byFabric) {
      for (const node of stranded) await detach(node, 'fabric_mismatch');
      const other = await fabrics.get(fabricRef);
      if (other) mismatches.push({ fabric: other, detached: stranded.length });
    }

    const live = await liveOf(fabric.id);
    const byNodeId = new Map(live.map((node) => [node.nodeId, node]));
    const listed = new Set<string>();
    let quarantined = 0;

    for (const view of list.nodes) {
      if (listed.has(view.nodeId)) continue;
      listed.add(view.nodeId);
      const node = byNodeId.get(view.nodeId);
      if (!node) {
        const created: MatterNode = {
          id: randomUUID(),
          fabricRef: fabric.id,
          nodeId: view.nodeId,
          displayName: null,
          description: null,
          location: null,
          lifecycleState: 'unclaimed',
          detachedReason: null,
          firstSeenAt: now,
          claimedAt: null,
          claimedBy: null,
          detachedAt: null,
          archivedAt: null,
          archivedBy: null,
          removedAt: null,
          removedBy: null,
          removalReason: null,
          mergedInto: null,
          attestationOverridden: null,
          createdAt: now,
          updatedAt: now,
          ...identityOf(view, now),
        };
        await nodes.insert(created);
        await syncNode(tables, created, view, now, counters);
        counters.nodesQuarantined += 1;
        quarantined += 1;
        audits.push({
          action: 'matter.node_quarantined',
          subject: { type: 'matter.node', ref: created.id },
          details: { nodeRef: created.id, fabricId: fabric.fabricId, nodeId: created.nodeId },
        });
        continue;
      }
      if (node.lifecycleState === 'archived') {
        observed.archivedReappeared += 1;
        continue;
      }
      if (node.lifecycleState === 'detached') {
        if (node.detachedReason === 'fabric_mismatch') {
          observed.mismatchedStillListed += 1;
          continue;
        }
        // Exact identity again (same fabric, same node ID): a re-attachment, never a silent add.
        const resultingState = reattachedState(node);
        node.lifecycleState = resultingState;
        node.detachedReason = null;
        node.detachedAt = null;
        node.updatedAt = now;
        await nodes.update(
          { id: node.id },
          { lifecycleState: resultingState, detachedReason: null, detachedAt: null, updatedAt: now },
        );
        counters.nodesReattached += 1;
        audits.push({
          action: 'matter.node_reattached',
          subject: { type: 'matter.node', ref: node.id },
          details: { nodeRef: node.id, fabricId: fabric.fabricId, nodeId: node.nodeId, resultingState },
        });
      }
      await syncNode(tables, node, view, now, counters);
    }

    for (const node of live) {
      if (listed.has(node.nodeId)) continue;
      if (node.lifecycleState === 'claimed' || node.lifecycleState === 'unclaimed')
        await detach(node, 'absent_from_sidecar');
    }

    for (const mismatch of mismatches) {
      audits.push({
        action: 'matter.fabric_mismatch_detected',
        subject: { type: 'matter.fabric', ref: mismatch.fabric.id },
        details: {
          fabricRef: mismatch.fabric.id,
          previousFabricId: mismatch.fabric.fabricId,
          detachedNodes: mismatch.detached,
          quarantinedNodes: quarantined,
        },
      });
    }
  }
}

function emptySummary(): ReconciliationSummary {
  return { changes: newCounters(), changeCount: 0, observed: newObservations(), nodesListed: 0 };
}

function viewOf(row: MatterReconciliationStatus | null): ReconciliationStatusView {
  return {
    lastStartedAt: row?.lastStartedAt ?? null,
    lastFinishedAt: row?.lastFinishedAt ?? null,
    lastResult: row?.lastResult ?? null,
    lastSummary: row?.lastSummary ? (JSON.parse(row.lastSummary) as ReconciliationSummary) : null,
    sidecarFabricId: row?.sidecarFabricId ?? null,
    lastTrigger: (row?.lastTrigger as ReconciliationTrigger | null | undefined) ?? null,
  };
}

function triggerOf(by: AuditBy, options: ReconciliationOptions): ReconciliationTrigger {
  return options.trigger ?? (by ? 'manual' : 'connect');
}

/** The trigger a coalesced run is recorded under: the one that says most about why state may have been missed. */
// A record, so a trigger added to RECONCILIATION_TRIGGERS without a rank does not compile. Lower ranks first.
const TRIGGER_RANK: Readonly<Record<ReconciliationTrigger, number>> = {
  fabric_mismatch: 0,
  sidecar_restart: 1,
  missed_sequence: 2,
  node_restarted: 3,
  subscription_reestablished: 4,
  administrators_changed: 5,
  recovery: 6,
  manual: 7,
  commissioned: 8,
  connect: 9,
};
function primaryTrigger(triggers: readonly ReconciliationTrigger[]): ReconciliationTrigger {
  return [...triggers].sort((left, right) => TRIGGER_RANK[left] - TRIGGER_RANK[right])[0] ?? 'connect';
}
