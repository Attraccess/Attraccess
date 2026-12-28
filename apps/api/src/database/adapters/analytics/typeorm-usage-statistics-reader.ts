import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, SelectQueryBuilder } from 'typeorm';
import {
  IntroductionHistoryAction,
  ResourceUsageAction,
  toUserSummary,
  type UserSummary,
} from '@attraccess/application-models';
import {
  Resource,
  ResourceIntroductionHistoryItem,
  ResourceMaintenance,
  ResourceUsage,
  User,
} from '@attraccess/database-entities';
import {
  UsageRecordsScope,
  UsageStatisticsReader,
  UsageStatisticsRecord,
  UsageStatisticsScope,
} from '../../../analytics/usage-statistics/usage-statistics-reader.port';

const inResourceGroup = (resourceIdColumn: string) =>
  `EXISTS (SELECT 1 FROM "resource_groups_resource_group" "membership"` +
  ` WHERE "membership"."resourceId" = ${resourceIdColumn} AND "membership"."resourceGroupId" = :resourceGroupId)`;

@Injectable()
export class TypeOrmUsageStatisticsReader implements UsageStatisticsReader {
  constructor(
    @InjectRepository(ResourceUsage) private readonly usages: Repository<ResourceUsage>,
    @InjectRepository(ResourceIntroductionHistoryItem)
    private readonly introductionHistory: Repository<ResourceIntroductionHistoryItem>,
    @InjectRepository(ResourceMaintenance) private readonly maintenances: Repository<ResourceMaintenance>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Resource) private readonly resources: Repository<Resource>,
  ) {}

  async findRecords(scope: UsageRecordsScope): Promise<UsageStatisticsRecord[]> {
    // Raw rows: a year of a busy workshop is many records, and only these columns are needed.
    const query = this.sessionQuery(scope)
      .select('usage.id', 'id')
      .addSelect('usage.previousUsageId', 'previousUsageId')
      .addSelect('usage.userId', 'userId')
      .addSelect('usage.resourceId', 'resourceId')
      .addSelect('usage.supervisorUserId', 'supervisorUserId')
      .addSelect('usage.startTime', 'startTime')
      .addSelect('usage.endTime', 'endTime')
      .andWhere('COALESCE(usage.sessionStartTime, usage.startTime) BETWEEN :start AND :end', {
        start: scope.start,
        end: scope.end,
      })
      .orderBy('usage.startTime', 'ASC')
      .addOrderBy('usage.id', 'ASC');
    if (scope.userId !== undefined) query.andWhere('usage.userId = :userId', { userId: scope.userId });
    return query.getRawMany<UsageStatisticsRecord>();
  }

  async countNewcomers(scope: UsageStatisticsScope): Promise<number> {
    const newcomers = await this.sessionQuery(scope)
      .select('usage.userId', 'userId')
      .andWhere('usage.userId IS NOT NULL AND usage.endTime IS NOT NULL')
      .groupBy('usage.userId')
      .having('MIN(usage.startTime) BETWEEN :start AND :end', { start: scope.start, end: scope.end })
      .getRawMany();
    return newcomers.length;
  }

  async countIntroductionsGiven(scope: UsageStatisticsScope): Promise<Map<number, number>> {
    // An automatic introduction after supervised sessions names its receiver as the performer; the supervisor is its tutor.
    const giver =
      'CASE WHEN history.performedByUserId = introduction.receiverUserId' +
      ' THEN introduction.tutorUserId ELSE history.performedByUserId END';
    const query = this.introductionHistory
      .createQueryBuilder('history')
      .innerJoin('history.introduction', 'introduction')
      .select(giver, 'userId')
      .addSelect('COUNT(*)', 'count')
      .where('history.action = :action', { action: IntroductionHistoryAction.GRANT })
      .andWhere('history.createdAt BETWEEN :start AND :end', { start: scope.start, end: scope.end })
      // An administrator who grants an introduction to their own account did not teach anybody.
      .andWhere(`${giver} <> introduction.receiverUserId`)
      .groupBy(giver);
    if (scope.resourceGroupId !== undefined) {
      query.andWhere(
        `(introduction.resourceGroupId = :resourceGroupId OR ${inResourceGroup('introduction.resourceId')})`,
        { resourceGroupId: scope.resourceGroupId },
      );
    }
    return toCounts(await query.getRawMany<CountRow>());
  }

  async countMaintenancesCompleted(scope: UsageStatisticsScope): Promise<Map<number | null, number>> {
    const query = this.maintenances
      .createQueryBuilder('maintenance')
      .select('maintenance.completedByUser', 'userId')
      .addSelect('COUNT(*)', 'count')
      .where('maintenance.completedAt BETWEEN :start AND :end', { start: scope.start, end: scope.end })
      .groupBy('maintenance.completedByUser');
    if (scope.resourceGroupId !== undefined) {
      query.andWhere(inResourceGroup('maintenance.resourceId'), { resourceGroupId: scope.resourceGroupId });
    }
    return toCounts(await query.getRawMany<CountRow<number | null>>());
  }

  async findActiveUsers(userIds: number[]): Promise<Map<number, UserSummary>> {
    if (userIds.length === 0) return new Map();
    const users = await this.users.find({
      where: { id: In(userIds) },
      select: { id: true, username: true, firstName: true, lastName: true, deletedAt: true },
    });
    return new Map(users.map((user) => [user.id, toUserSummary(user)]));
  }

  async findResourceNames(resourceIds: number[]): Promise<Map<number, string>> {
    if (resourceIds.length === 0) return new Map();
    const resources = await this.resources.find({
      where: { id: In(resourceIds) },
      select: { id: true, name: true },
      withDeleted: true,
    });
    return new Map(resources.map((resource) => [resource.id, resource.name]));
  }

  private sessionQuery(scope: UsageStatisticsScope): SelectQueryBuilder<ResourceUsage> {
    const query = this.usages
      .createQueryBuilder('usage')
      .where('usage.usageAction = :action AND usage.lifecyclePending = false', { action: ResourceUsageAction.Usage });
    if (scope.resourceGroupId !== undefined) {
      query.andWhere(inResourceGroup('usage.resourceId'), { resourceGroupId: scope.resourceGroupId });
    }
    return query;
  }
}

interface CountRow<TUserId = number> {
  userId: TUserId;
  /** PostgreSQL returns COUNT(*) as text. */
  count: string;
}

function toCounts<TUserId>(rows: CountRow<TUserId>[]): Map<TUserId, number> {
  return new Map(rows.map((row) => [row.userId, Number(row.count)]));
}
