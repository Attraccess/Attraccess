import type { EventReadResult } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService } from '../connection/connection.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { isCommissionedFabrics, MatterDeviceEventService } from './device-events.service';
import { nodeKey } from './subject';

/** The longest one recovery read may take. The sidecar answers `unavailable` for a sleeping or gone node before it. */
export const RECOVERY_READ_DEADLINE_MS = 15_000;
/** Pages of one node's recovery read (each up to `MAX_EVENT_READ_EVENTS`); the next run continues after the last. */
export const MAX_RECOVERY_PAGES = 10;

/**
 * Reads what the history missed: the current health and fabric counts from the sidecar's snapshot, and the events of
 * every node with a recovery pending from the device's event log. Recovered events go through the ledger, carry the
 * device's own timestamps, and an unrecoverable range becomes exactly one gap entry. Runs one at a time.
 */
@Injectable()
export class MatterRecoveryService {
  private running: Promise<void> = Promise.resolve();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterDeviceEventService) private readonly events: MatterDeviceEventService,
  ) {}

  private get connection() {
    return this.connectionService.connection;
  }

  /** Recovers the given nodes, or every pending one. Never rejects. */
  recover(nodeKeys?: readonly string[]): Promise<void> {
    this.running = this.running.then(() =>
      this.run(nodeKeys).catch(() => this.context.logger.warn?.('Recovering missed Matter events failed.')),
    );
    return this.running;
  }

  private async run(nodeKeys?: readonly string[]): Promise<void> {
    const present = await this.applySnapshot();
    // Without the snapshot nothing can be read either.
    if (present === null) return;
    for (const { node, recoverFrom } of await this.events.pendingRecovery(nodeKeys)) {
      const [fabricId, nodeId] = node.split(':');
      // A node that left the fabric (or a fabric that is gone) has nothing left to read.
      if (!present.has(node)) await this.events.forget(fabricId, nodeId);
      else await this.recoverNode(node, nodeId, BigInt(recoverFrom));
    }
  }

  /** Applies health and fabric counts, and returns the nodes the sidecar has; null when it cannot say. */
  private async applySnapshot(): Promise<Set<string> | null> {
    try {
      const { nodes } = await this.connection.request('nodes.state.list');
      for (const node of nodes) {
        await this.events.ingestHealth(node.health, node.takenAt);
        for (const attribute of node.attributes) {
          const payload = { fabricId: node.fabricId, nodeId: node.nodeId, observedAt: node.takenAt, ...attribute };
          // A fabric count that changed while nothing watched is an administrator change found later.
          if (!isCommissionedFabrics(payload)) continue;
          await this.events.ingestCommissionedFabrics({ ...payload, source: 'read' }, node.takenAt);
        }
      }
      return new Set(nodes.map((node) => nodeKey(node.fabricId, node.nodeId)));
    } catch (error) {
      if (error instanceof SidecarClientError) return null;
      throw error;
    }
  }

  private async recoverNode(node: string, nodeId: string, from: bigint): Promise<void> {
    let eventMin = from;
    let lostTo: bigint | null = null;
    for (let page = 0; page < MAX_RECOVERY_PAGES; page += 1) {
      let read: EventReadResult;
      try {
        read = await this.connection.request('nodes.events.read', {
          params: { nodeId },
          body: { eventMin: eventMin.toString(), deadlineMs: RECOVERY_READ_DEADLINE_MS },
          timeoutMs: RECOVERY_READ_DEADLINE_MS + 5_000,
        });
      } catch (error) {
        // It stays pending and is read on the next run.
        if (error instanceof SidecarClientError) return;
        throw error;
      }
      // Asleep or unreachable: read on the next run (the next check-in or reconnect).
      if (read.status === 'unavailable') return;
      if (page === 0 && read.status === 'truncated' && read.oldestEventNumber !== null) {
        lostTo = BigInt(read.oldestEventNumber) - 1n;
      }
      for (const event of read.events) await this.events.ingestEvent(event, event.receivedAt, from);
      if (!read.hasMore || read.newestEventNumber === null) break;
      eventMin = BigInt(read.newestEventNumber) + 1n;
      if (page === MAX_RECOVERY_PAGES - 1) {
        // Not finished: what is read stays applied, and the next run continues from here.
        await this.events.completeRecovery(node, lostTo, eventMin);
        return;
      }
    }
    await this.events.completeRecovery(node, lostTo);
  }
}
