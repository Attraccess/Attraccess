import type { ResourceUsage } from '@attraccess/database-entities';
import type { EntityManager } from 'typeorm';

/**
 * A project switch that splits a session ends its usage record and continues it in a new one linked through
 * `previousUsageId`. The records of such a chain are one session.
 */
export interface SessionChain {
  /** The first record (it continues none): its id and start time are the session's. */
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
  SELECT "headId", "id", "previousUsageId" IS NULL AS "first" FROM "part"`;

/**
 * The chains of the given records. Only continuations need a query: any other record is a chain of its own. A chain
 * whose first record cannot be found (a circular link) keeps the asked record as its first.
 */
export async function sessionChains(
  manager: EntityManager,
  heads: Pick<ResourceUsage, 'id' | 'previousUsageId'>[],
): Promise<Map<number, SessionChain>> {
  const chains = new Map(heads.map(({ id }) => [id, { firstId: id, partIds: [id] }]));
  const continued = heads.filter((head) => head.previousUsageId != null).map((head) => head.id);
  if (continued.length === 0) return chains;
  const parts: { headId: number; id: number; first: boolean }[] = await manager.query(CHAINS, [continued]);
  for (const { headId, id, first } of parts) {
    const chain = chains.get(headId);
    if (!chain || id === headId) continue;
    chain.partIds.push(id);
    if (first) chain.firstId = id;
  }
  return chains;
}
