import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Not } from 'typeorm';
import {
  Resource,
  ResourceGroup,
  ResourceIntroducer,
  ResourceIntroduction,
  ResourceIntroductionHistoryItem,
  ResourceUsage,
} from '@attraccess/database-entities';
import { IntroductionHistoryAction, type UserAccessSnapshot } from '@attraccess/application-models';
import type { UserAccessStore } from '../../../resources/introductions/user-access-store.port';
import { collectBy, readGroupMembers } from './group-members';
import { newestFirst } from './introduction-mappers';

const policyColumns = {
  id: true,
  name: true,
  retrainingMaxAgeDays: true,
  retrainingMaxInactivityDays: true,
  retrainingBlocksAccess: true,
} as const;

@Injectable()
export class TypeOrmUserAccessStore implements UserAccessStore {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async load(userId: number): Promise<UserAccessSnapshot> {
    // Members and history are read apart and matched by id: loaded as relations, TypeORM compares every row with every
    // other one, which blocks the process for seconds in a large workshop.
    const [resources, groups, members, introductions, history, lastUses, grants] = await Promise.all([
      this.dataSource.getRepository(Resource).find({ select: policyColumns, order: { name: 'ASC', id: 'ASC' } }),
      this.dataSource.getRepository(ResourceGroup).find({ select: policyColumns, order: { name: 'ASC', id: 'ASC' } }),
      readGroupMembers(this.dataSource.manager),
      this.dataSource.getRepository(ResourceIntroduction).find({
        where: { receiverUserId: userId },
        select: { id: true, resourceId: true, resourceGroupId: true, completedAt: true, createdAt: true },
      }),
      this.dataSource.getRepository(ResourceIntroductionHistoryItem).find({
        where: { introduction: { receiverUserId: userId } },
        select: { id: true, introductionId: true, action: true, createdAt: true },
      }),
      // The latest ended usage per resource: one row each, however long the user's history is.
      this.dataSource
        .getRepository(ResourceUsage)
        .createQueryBuilder('usage')
        .select('usage.resourceId', 'resourceId')
        .addSelect('MAX(usage.endTime)', 'endTime')
        .where({ userId, endTime: Not(IsNull()) })
        .groupBy('usage.resourceId')
        .getRawMany<{ resourceId: number; endTime: Date }>(),
      this.dataSource.getRepository(ResourceIntroducer).find({ where: { userId } }),
    ]);
    const historyOf = collectBy(history, (item) => item.introductionId);

    return {
      resources,
      groups: groups.map((group) => ({ ...group, resourceIds: (members.get(group.id) ?? []).map(({ id }) => id) })),
      introductions: introductions.map((introduction) => {
        const items = [...(historyOf.get(introduction.id) ?? [])].sort(newestFirst);
        const latest = items[0];
        const grant = items.find((item) => item.action === IntroductionHistoryAction.GRANT);
        return {
          id: introduction.id,
          resourceId: introduction.resourceId ?? null,
          resourceGroupId: introduction.resourceGroupId ?? null,
          latest: latest ? { action: latest.action, createdAt: latest.createdAt } : null,
          trainedAt: grant?.createdAt ?? introduction.completedAt ?? introduction.createdAt,
        };
      }),
      lastUsedAt: new Map(lastUses.map(({ resourceId, endTime }) => [resourceId, endTime])),
      grants: grants.map(({ type, resourceId, resourceGroupId }) => ({
        type,
        resourceId: resourceId ?? null,
        resourceGroupId: resourceGroupId ?? null,
      })),
    };
  }
}
