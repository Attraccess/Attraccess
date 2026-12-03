import type { DeviceEventPayload } from '@attraccess/matter-contract';
import type { MatterTables } from '../plugin-storage/access';
import type { MatterEndpoint, MatterNode, MatterNodeHealth } from './entities';
import { bigOrNull, emptyHealthRow, gapAudit, type PendingAudit } from './history-entries';

// The recovery side of the dedup ledger (ATT-1004): which nodes must read their events again, from where, and the
// one gap entry per range the device no longer held. Each function runs inside the caller's transaction.

/** Outcome, health and gap keys older than this are pruned. */
export const DEDUP_RETENTION_MS = 30 * 24 * 60 * 60_000;
/**
 * Event keys are kept for a shorter time: every event of every cluster writes one, and a duplicate arrives within the
 * sidecar's replay window or a resubscription's priming report. A node with a recovery pending keeps its keys.
 */
export const EVENT_KEY_RETENTION_MS = 2 * 24 * 60 * 60_000;

/** The node (and endpoint) an event names, when it is one the plugin manages. */
export type Target = { node: MatterNode; endpoint: MatterEndpoint | null; fabricId: string };

/** Events reach claimed, unclaimed and detached nodes of the active fabric the event names. */
export async function resolveTarget(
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

/** Every node with a baseline and no recovery pending recovers from the event after its last one. */
export async function markUnobservedRows({ nodeHealth }: MatterTables, now: string): Promise<void> {
  for (const row of (await nodeHealth.find({ where: { recoverFrom: null } })) as MatterNodeHealth[]) {
    const last = bigOrNull(row.lastEventNumber);
    if (last === null) continue;
    await nodeHealth.update(
      { nodeRef: row.nodeRef },
      { recoverFrom: (last + 1n).toString(), unobservedSince: row.unobservedSince ?? now, updatedAt: now },
    );
  }
}

/** Each node of these events recovers from the lowest of them (or from where it already would, if lower). */
export async function markMissedRows(
  tables: MatterTables,
  events: readonly DeviceEventPayload[],
  now: string,
): Promise<void> {
  const lowest = new Map<string, DeviceEventPayload>();
  for (const event of events) {
    const key = `${event.fabricId}/${event.nodeId}`;
    const known = lowest.get(key);
    if (!known || BigInt(event.eventNumber) < BigInt(known.eventNumber)) lowest.set(key, event);
  }
  for (const event of lowest.values()) {
    const target = await resolveTarget(tables, event.fabricId, event.nodeId, null);
    if (!target) continue;
    const row =
      ((await tables.nodeHealth.get(target.node.id)) as MatterNodeHealth | null) ?? emptyHealthRow(target.node.id, now);
    const from = bigOrNull(row.recoverFrom);
    const number = BigInt(event.eventNumber);
    if (from !== null && from <= number) continue;
    await tables.nodeHealth.upsert(
      { ...row, recoverFrom: number.toString(), unobservedSince: row.unobservedSince ?? now, updatedAt: now },
      { conflictOn: ['nodeRef'], update: ['recoverFrom', 'unobservedSince', 'updatedAt'] },
    );
  }
}

/**
 * Ends (or advances) a node's recovery. Returns the gap entry to record, once per lost range. The node stays pending
 * when `continueFrom` is given (more to read) or its subscription is down again: events after the read may be missed.
 */
export async function completeRecoveryRow(
  tables: MatterTables,
  nodeRef: string,
  read: { lostTo: bigint | null; continueFrom: bigint | null },
  now: string,
): Promise<PendingAudit | null> {
  const row = (await tables.nodeHealth.get(nodeRef)) as MatterNodeHealth | null;
  const from = bigOrNull(row?.recoverFrom);
  if (!row || from === null) return null;
  let gap: PendingAudit | null = null;
  const { lostTo, continueFrom } = read;
  if (lostTo !== null && lostTo >= from) {
    const key = `gap:${nodeRef}:${from}:${lostTo}`;
    if (!(await tables.dedupKeys.get(key))) {
      await tables.dedupKeys.insert({ key, kind: 'gap', nodeRef, createdAt: now });
      const node = (await tables.nodes.get(nodeRef)) as MatterNode | null;
      const fabric = node ? await tables.fabrics.get(node.fabricRef) : null;
      gap = gapAudit(nodeRef, node, fabric?.fabricId, { from, to: lostTo, unobservedSince: row.unobservedSince }, now);
    }
  }
  const last = bigOrNull(row.lastEventNumber);
  const resumeAt = continueFrom ?? (row.subscriptionActive === false && last !== null ? last + 1n : null);
  await tables.nodeHealth.update(
    { nodeRef },
    resumeAt === null
      ? { recoverFrom: null, unobservedSince: null, updatedAt: now }
      : { recoverFrom: resumeAt.toString(), updatedAt: now },
  );
  return gap;
}

/** Drops ledger keys past retention: event keys after two days (not while their node recovers), the rest after 30. */
export async function pruneLedgerRows({ dedupKeys, nodeHealth }: MatterTables, now: Date): Promise<number> {
  const cutoff = (ms: number) => new Date(now.getTime() - ms).toISOString();
  // A node still to recover may read events again that it applied long ago: its event keys stay until it has.
  const pending = (await nodeHealth.find({ where: { recoverFrom: { ne: null } } })).map((row) => row.nodeRef);
  const events = await dedupKeys.delete({
    kind: 'event',
    createdAt: { lt: cutoff(EVENT_KEY_RETENTION_MS) },
    ...(pending.length > 0 ? { nodeRef: { notIn: pending } } : {}),
  });
  return events + (await dedupKeys.delete({ createdAt: { lt: cutoff(DEDUP_RETENTION_MS) } }));
}
