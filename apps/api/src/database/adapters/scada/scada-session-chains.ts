import { ResourceMeteringSession, ResourceUsage } from '@attraccess/database-entities';
import { EntityManager, In } from 'typeorm';

/**
 * A project switch that splits a session ends its usage record and continues it in a new one linked through
 * `previousUsageId`. The feed publishes the whole chain as one session.
 */
export interface SessionChain {
  /** The first record: its id and start time are the session's. */
  firstId: number;
  /** All records of the session, the asked one included. */
  partIds: number[];
}

/** From each asked record back to the first one. `UNION` (not `ALL`) cannot run away on a corrupt, circular link. */
const CHAINS = `
  WITH RECURSIVE "part"("headId", "id", "previousUsageId") AS (
    SELECT u."id", u."id", u."previousUsageId" FROM "resource_usage" u WHERE u."id" = ANY($1::int[])
    UNION
    SELECT "part"."headId", u."id", u."previousUsageId"
    FROM "part" JOIN "resource_usage" u ON u."id" = "part"."previousUsageId"
  )
  SELECT "headId", "id" FROM "part"`;

/** The chains of the given records. Only continuations need a query: any other record is a chain of its own. */
export async function sessionChains(
  manager: EntityManager,
  heads: Pick<ResourceUsage, 'id' | 'previousUsageId'>[],
): Promise<Map<number, SessionChain>> {
  const chains = new Map(heads.map(({ id }) => [id, { firstId: id, partIds: [id] }]));
  const continued = heads.filter((head) => head.previousUsageId != null).map((head) => head.id);
  if (continued.length === 0) return chains;
  const parts: { headId: number; id: number }[] = await manager.query(CHAINS, [continued]);
  for (const { headId, id } of parts) {
    const chain = chains.get(headId);
    if (!chain || id === headId) continue;
    chain.partIds.push(id);
    // Record ids grow along a chain.
    chain.firstId = Math.min(chain.firstId, id);
  }
  return chains;
}

/** Per record id: per meter id, what the record consumed, in billionths. */
export async function consumptionByUsage(
  manager: EntityManager,
  usageIds: number[],
): Promise<Map<number, Map<number, bigint>>> {
  const result = new Map<number, Map<number, bigint>>();
  if (usageIds.length === 0) return result;
  const sessions = await manager.find(ResourceMeteringSession, { where: { usageId: In(usageIds) } });
  for (const session of sessions) {
    const consumed = session.consumedValue ?? session.latestValue;
    if (consumed === null || session.usageId === null) continue;
    const meters = result.get(session.usageId) ?? new Map<number, bigint>();
    meters.set(session.meterId, (meters.get(session.meterId) ?? BigInt(0)) + BigInt(consumed));
    result.set(session.usageId, meters);
  }
  return result;
}

/** Per meter id: the sum of what the records consumed, in billionths. A meter none of them read is left out. */
export function summedConsumption(
  byUsage: Map<number, Map<number, bigint>>,
  usageIds: number[],
): Record<number, string> {
  const sums = new Map<number, bigint>();
  for (const usageId of usageIds) {
    for (const [meterId, value] of byUsage.get(usageId) ?? []) {
      sums.set(meterId, (sums.get(meterId) ?? BigInt(0)) + value);
    }
  }
  return Object.fromEntries([...sums].map(([meterId, value]) => [meterId, value.toString()]));
}
