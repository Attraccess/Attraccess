import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Not } from 'typeorm';
import {
  Resource,
  ResourceGroup,
  ResourceIntroducer,
  ResourceIntroduction,
  ResourceUsage,
} from '@attraccess/database-entities';
import { IntroductionHistoryAction, type UserAccessSnapshot } from '@attraccess/application-models';
import type { UserAccessStore } from '../../../resources/introductions/user-access-store.port';

const policyColumns = {
  id: true,
  name: true,
  retrainingMaxAgeDays: true,
  retrainingMaxInactivityDays: true,
  retrainingBlocksAccess: true,
} as const;

/** Newest first, and the higher id for items of the same moment: the order of the access checks. */
const newestFirst = (a: { id: number; createdAt: Date }, b: { id: number; createdAt: Date }) =>
  b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id;

@Injectable()
export class TypeOrmUserAccessStore implements UserAccessStore {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async load(userId: number): Promise<UserAccessSnapshot> {
    const [resources, groups, introductions, lastUses, grants] = await Promise.all([
      this.dataSource.getRepository(Resource).find({ select: policyColumns, order: { name: 'ASC', id: 'ASC' } }),
      this.dataSource.getRepository(ResourceGroup).find({
        select: { ...policyColumns, resources: { id: true } },
        relations: { resources: true },
        relationLoadStrategy: 'query',
        order: { name: 'ASC', id: 'ASC' },
      }),
      this.dataSource.getRepository(ResourceIntroduction).find({
        where: { receiverUserId: userId },
        select: {
          id: true,
          resourceId: true,
          resourceGroupId: true,
          completedAt: true,
          createdAt: true,
          history: { id: true, action: true, createdAt: true },
        },
        relations: { history: true },
        relationLoadStrategy: 'query',
      }),
      // The latest ended usage per resource: one row each, however long the user's history is.
      this.dataSource
        .getRepository(ResourceUsage)
        .createQueryBuilder('usage')
        .distinctOn(['usage.resourceId'])
        .where({ userId, endTime: Not(IsNull()) })
        .orderBy('usage.resourceId')
        .addOrderBy('usage.endTime', 'DESC')
        .getMany(),
      this.dataSource.getRepository(ResourceIntroducer).find({ where: { userId } }),
    ]);

    return {
      resources,
      groups: groups.map(({ resources: members, ...group }) => ({
        ...group,
        resourceIds: (members ?? []).map(({ id }) => id),
      })),
      introductions: introductions.map((introduction) => {
        const history = [...introduction.history].sort(newestFirst);
        const latest = history[0];
        const grant = history.find((item) => item.action === IntroductionHistoryAction.GRANT);
        return {
          id: introduction.id,
          resourceId: introduction.resourceId ?? null,
          resourceGroupId: introduction.resourceGroupId ?? null,
          latest: latest ? { action: latest.action, createdAt: latest.createdAt } : null,
          trainedAt: grant?.createdAt ?? introduction.completedAt ?? introduction.createdAt,
        };
      }),
      lastUsedAt: new Map(lastUses.map((usage) => [usage.resourceId, usage.endTime])),
      grants: grants.map(({ type, resourceId, resourceGroupId }) => ({
        type,
        resourceId: resourceId ?? null,
        resourceGroupId: resourceGroupId ?? null,
      })),
    };
  }
}
