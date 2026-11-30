import { ResourceMeteringSession } from '@attraccess/database-entities';
import { EntityManager, In } from 'typeorm';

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
