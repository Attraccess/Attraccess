// The bookkeeping that writes each history entry exactly once and finds history gaps: per node where its events stand
// and what still has to be read, and the keys already written. Each function runs inside the caller's transaction.
import type { DeviceEventPayload } from '@attraccess/matter-contract';
import type { MatterTables, NodeHistoryRow } from '../plugin-storage/access';
import { nodeKey } from './subject';

/** Outcome, health and gap keys older than this are pruned. */
export const KEY_RETENTION_MS = 30 * 24 * 60 * 60_000;
/**
 * Event keys are kept for a shorter time: every event of every cluster writes one, and a duplicate arrives within the
 * sidecar's replay window or a resubscription's priming report. A node with a recovery pending keeps its keys.
 */
export const EVENT_KEY_RETENTION_MS = 2 * 24 * 60 * 60_000;

export const bigOrNull = (value: string | null | undefined): bigint | null => {
  if (value === null || value === undefined) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
};

export async function historyRow(tables: MatterTables, node: string, now: string): Promise<NodeHistoryRow> {
  return (
    (await tables.nodeHistory.get(node)) ?? {
      node,
      lastEventNumber: null,
      recoverFrom: null,
      unobservedSince: null,
      knownHealthState: null,
      commissionedFabrics: null,
      updatedAt: now,
    }
  );
}

export function saveRow(tables: MatterTables, row: NodeHistoryRow, now: string) {
  return tables.nodeHistory.upsert({ ...row, updatedAt: now }, { conflictOn: ['node'] });
}

/** Takes a ledger key; false when it was taken before. */
export async function takeKey(tables: MatterTables, key: string, now: string): Promise<boolean> {
  if (await tables.historyKeys.get(key)) return false;
  await tables.historyKeys.insert({ key, createdAt: now });
  return true;
}

/** Marks the events after the last applied one as possibly missed, unless a recovery is already pending. */
export function markUnobserved(row: NodeHistoryRow, now: string, baseline = bigOrNull(row.lastEventNumber)): boolean {
  if (baseline === null || row.recoverFrom !== null) return false;
  row.recoverFrom = (baseline + 1n).toString();
  row.unobservedSince ??= now;
  return true;
}

/** Every node with a baseline recovers from the event after its last one. */
export async function markAllUnobserved(tables: MatterTables, now: string): Promise<void> {
  for (const row of await tables.nodeHistory.find({ where: { recoverFrom: null } })) {
    if (markUnobserved(row, now)) await saveRow(tables, row, now);
  }
}

/** Each node of these events recovers from the lowest of them (or from where it already would, if lower). */
export async function markMissed(tables: MatterTables, events: readonly DeviceEventPayload[], now: string) {
  const lowest = new Map<string, bigint>();
  for (const event of events) {
    const node = nodeKey(event.fabricId, event.nodeId);
    const number = BigInt(event.eventNumber);
    const known = lowest.get(node);
    if (known === undefined || number < known) lowest.set(node, number);
  }
  for (const [node, number] of lowest) {
    const row = await historyRow(tables, node, now);
    const from = bigOrNull(row.recoverFrom);
    if (from !== null && from <= number) continue;
    row.recoverFrom = number.toString();
    row.unobservedSince ??= now;
    await saveRow(tables, row, now);
  }
}

export type LostRange = { from: bigint; to: bigint; unobservedSince: string | null };

/**
 * Ends (or advances) a node's recovery. Returns the lost range to record, once per range. The node stays pending when
 * `continueFrom` is given (more to read).
 */
export async function completeRecovery(
  tables: MatterTables,
  node: string,
  read: { lostTo: bigint | null; continueFrom: bigint | null },
  now: string,
): Promise<LostRange | null> {
  const row = await tables.nodeHistory.get(node);
  const from = bigOrNull(row?.recoverFrom);
  if (!row || from === null) return null;
  const { lostTo, continueFrom } = read;
  let gap: LostRange | null = null;
  if (lostTo !== null && lostTo >= from && (await takeKey(tables, `gap:${node}:${from}:${lostTo}`, now))) {
    gap = { from, to: lostTo, unobservedSince: row.unobservedSince };
  }
  row.recoverFrom = continueFrom === null ? null : continueFrom.toString();
  if (continueFrom === null) row.unobservedSince = null;
  await saveRow(tables, row, now);
  return gap;
}

/** Drops ledger keys past retention: event keys after two days (not while their node recovers), the rest after 30. */
export async function pruneKeys({ historyKeys, nodeHistory }: MatterTables, now: Date): Promise<void> {
  const cutoff = (ms: number) => new Date(now.getTime() - ms).toISOString();
  // A node still to recover may read events again that it applied long ago: its event keys stay until it has.
  const pending = (await nodeHistory.find({ where: { recoverFrom: { ne: null } } })).map((row) => `event:${row.node}:`);
  await historyKeys.delete({
    and: [
      { key: { startsWith: 'event:' } },
      { createdAt: { lt: cutoff(EVENT_KEY_RETENTION_MS) } },
      ...pending.map((prefix) => ({ not: { key: { startsWith: prefix } } })),
    ],
  });
  await historyKeys.delete({ createdAt: { lt: cutoff(KEY_RETENTION_MS) } });
}
