import { ResourceGroup } from '@attraccess/database-entities';
import type { EntityManager } from 'typeorm';

/** The rows by key, in their order. One pass, so it stays fast with thousands of rows. */
export function collectBy<T>(rows: T[], keyOf: (row: T) => number): Map<number, T[]> {
  const collected = new Map<number, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const known = collected.get(key);
    if (known) known.push(row);
    else collected.set(key, [row]);
  }
  return collected;
}

interface GroupMemberRow {
  groupId: number;
  id: number;
  name: string;
}

/**
 * The resources of every group that are not deleted, by group id. Plain rows instead of the `resources` relation:
 * TypeORM would compare every group and every resource with every membership, in memory.
 */
export async function readGroupMembers(manager: EntityManager): Promise<Map<number, GroupMemberRow[]>> {
  const rows = await manager
    .getRepository(ResourceGroup)
    .createQueryBuilder('grp')
    .innerJoin('grp.resources', 'resource')
    .select('grp.id', 'groupId')
    .addSelect('resource.id', 'id')
    .addSelect('resource.name', 'name')
    .getRawMany<GroupMemberRow>();
  return collectBy(rows, ({ groupId }) => groupId);
}
