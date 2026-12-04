import type { DeviceStatePayload, EventReadResult, NodeStateSnapshot } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import type { ReconciliationTrigger } from '../connection/audit';
import { MatterConnectionService } from '../connection/connection.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { MatterDeviceEventService } from './device-events.service';
import { isCommissionedFabrics } from './history-entries';
import { MatterStateService, type StateEvent } from './state.service';

/** The longest one recovery read may take. The sidecar answers `unavailable` for a sleeping or gone node before it. */
export const RECOVERY_READ_DEADLINE_MS = 15_000;
/** Pages of one node's recovery read (each up to `MAX_EVENT_READ_EVENTS`); the next run continues after the last. */
export const MAX_RECOVERY_PAGES = 10;

export type RecoveryResult = {
  /** State values applied from the snapshot; differences are marked "changed while not observed". */
  snapshotValues: number;
  eventsRecovered: number;
  gaps: number;
  /**
   * Nodes whose recovery is incomplete: their events could not be read now (asleep, unreachable), or the snapshot left
   * out some of their values (truncated), which then keep their stored value. They are tried again on the next run.
   */
  pending: number;
};

export const emptyRecovery = (): RecoveryResult => ({ snapshotValues: 0, eventsRecovered: 0, gaps: 0, pending: 0 });

/** Triggers after which nothing tells which nodes missed events: every node with a baseline recovers. */
const FLEET_TRIGGERS: ReadonlySet<ReconciliationTrigger> = new Set(['sidecar_restart', 'missed_sequence']);

/**
 * The second half of a reconciliation (ATT-1004): after the inventory is applied, the current values come from the
 * sidecar's snapshot and the events missed while nothing observed the node from a read of the device's event log.
 * Snapshot values never become transitions or audit entries; recovered events go through the dedup ledger, carry the
 * device's own timestamps, and an unrecoverable range becomes exactly one gap entry.
 */
@Injectable()
export class MatterRecoveryService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterStateService) private readonly state: MatterStateService,
    @Inject(MatterDeviceEventService) private readonly events: MatterDeviceEventService,
  ) {}

  private get connection() {
    return this.connectionService.connection;
  }

  async recover(trigger: ReconciliationTrigger, nodeRefs?: readonly string[]): Promise<RecoveryResult> {
    const result = emptyRecovery();
    const capability = this.connection
      .status()
      .capabilities?.capabilities.find((entry) => entry.family === 'subscriptions');
    if (capability && !capability.available) return result;
    if (FLEET_TRIGGERS.has(trigger)) await this.events.markUnobserved();
    const snapshot = await this.applySnapshot();
    result.snapshotValues = snapshot.values;
    result.pending += snapshot.truncatedNodes;
    for (const row of await this.events.pendingRecovery(nodeRefs)) {
      try {
        await this.recoverNode(row.nodeRef, row.recoverFrom as string, result);
      } catch {
        // One node failing leaves it pending; the others still recover.
        result.pending += 1;
        this.context.logger.warn?.('Recovering the events of a Matter node failed.');
      }
    }
    return result;
  }

  /** The bulk snapshot as "reconciled" reports: a differing value is changed-while-unobserved, never a transition. */
  private async applySnapshot(): Promise<{ values: number; truncatedNodes: number }> {
    let snapshot: { nodes: NodeStateSnapshot[] };
    try {
      snapshot = await this.connection.request('nodes.state.list');
    } catch (error) {
      if (error instanceof SidecarClientError) return { values: 0, truncatedNodes: 0 };
      throw error;
    }
    const events: StateEvent[] = [];
    let truncatedNodes = 0;
    for (const node of snapshot.nodes) {
      await this.events.ingestHealth(node.health, node.takenAt);
      if (node.truncated) {
        // The values left out keep what was stored: this node's recovery is incomplete, not done.
        truncatedNodes += 1;
        this.context.logger.warn?.('A Matter node has more values than one snapshot holds; some were not refreshed.');
      }
      for (const attribute of node.attributes) {
        const payload: DeviceStatePayload = {
          fabricId: node.fabricId,
          nodeId: node.nodeId,
          endpointId: attribute.endpointId,
          clusterId: attribute.clusterId,
          attributeId: attribute.attributeId,
          value: attribute.value,
          observedAt: node.takenAt,
          source: 'read',
        };
        events.push({ type: 'device.state', payload, reconciled: true, receivedAt: node.takenAt });
        // A fabric count that changed while nothing watched is an administrator change found later.
        if (isCommissionedFabrics(payload)) await this.events.ingestCommissionedFabrics(payload, node.takenAt);
      }
    }
    await this.state.ingest(events);
    return { values: events.length, truncatedNodes };
  }

  private async recoverNode(nodeRef: string, recoverFrom: string, result: RecoveryResult): Promise<void> {
    const health = await this.events.health(nodeRef);
    const node = await this.nodeIds(nodeRef);
    if (!health || !node) return;
    const from = BigInt(recoverFrom);
    let eventMin = from;
    let lostTo: bigint | null = null;
    for (let page = 0; page < MAX_RECOVERY_PAGES; page += 1) {
      let read: EventReadResult;
      try {
        read = await this.connection.request('nodes.events.read', {
          params: { nodeId: node.nodeId },
          body: { eventMin: eventMin.toString(), deadlineMs: RECOVERY_READ_DEADLINE_MS },
          timeoutMs: RECOVERY_READ_DEADLINE_MS + 5_000,
        });
      } catch (error) {
        if (!(error instanceof SidecarClientError)) throw error;
        result.pending += 1;
        return;
      }
      if (read.status === 'unavailable') {
        // Asleep or unreachable: it stays pending and is read on the next run (the next check-in or reconnect).
        result.pending += 1;
        return;
      }
      if (page === 0 && read.status === 'truncated' && read.oldestEventNumber !== null) {
        lostTo = BigInt(read.oldestEventNumber) - 1n;
      }
      for (const event of read.events) {
        await this.events.ingestEvent(event, event.receivedAt, from);
        result.eventsRecovered += 1;
      }
      if (!read.hasMore || read.newestEventNumber === null) break;
      eventMin = BigInt(read.newestEventNumber) + 1n;
      if (page === MAX_RECOVERY_PAGES - 1) {
        // Not finished: what is read stays applied (with any gap found), and the next run continues from here.
        if (await this.events.completeRecovery(nodeRef, lostTo, undefined, eventMin)) result.gaps += 1;
        result.pending += 1;
        return;
      }
    }
    if (await this.events.completeRecovery(nodeRef, lostTo)) result.gaps += 1;
  }

  private async nodeIds(nodeRef: string): Promise<{ nodeId: string } | null> {
    const node = await matterStorage(this.context).tables.nodes.get(nodeRef);
    return node ? { nodeId: node.nodeId } : null;
  }
}
