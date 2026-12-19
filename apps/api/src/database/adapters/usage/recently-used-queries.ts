import { ResourceUsage } from '@attraccess/database-entities';
import type { EntityManager } from 'typeorm';
import type { RecentlyUsedResourceId } from '../../../resources/usage/usage-session-store.port';

/** The user's resources by their newest own row (a session or a door action): one grouped read on the userId index. */
export async function findRecentlyUsedResourceIds(
  manager: EntityManager,
  userId: number,
  limit: number,
  offset: number,
): Promise<RecentlyUsedResourceId[]> {
  const rows = await manager
    .getRepository(ResourceUsage)
    .createQueryBuilder('usage')
    .select('usage.resourceId', 'resourceId')
    .addSelect('MAX(usage.startTime)', 'lastUsedAt')
    .where('usage.userId = :userId', { userId })
    .andWhere('usage.lifecyclePending = false')
    .groupBy('usage.resourceId')
    .orderBy('MAX(usage.startTime)', 'DESC')
    .addOrderBy('MAX(usage.id)', 'DESC')
    .limit(limit)
    .offset(offset)
    .getRawMany<{ resourceId: number; lastUsedAt: Date | string }>();
  return rows.map((row) => ({ resourceId: Number(row.resourceId), lastUsedAt: new Date(row.lastUsedAt) }));
}
