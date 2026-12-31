import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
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
import type {
  UsageBreakdown,
  UsageFigures,
  UsageOverviewFigures,
  UsageSessionsScope,
  UsageStatisticsReader,
  UsageStatisticsScope,
} from '../../../analytics/usage-statistics/usage-statistics-reader.port';
import {
  figuresSql,
  jsonRowsSql,
  minutesSql,
  resourceFilterSql,
  sessionsCte,
  SqlParameters,
} from './usage-sessions-sql';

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

  async findBreakdown(scope: UsageSessionsScope, timeZone: string, longestLimit: number): Promise<UsageBreakdown> {
    const parameters = new SqlParameters();
    const sessions = sessionsCte(scope, parameters);
    const zone = parameters.add(timeZone);
    const userIds = scope.userIds ? parameters.add(scope.userIds) : undefined;
    const limit = parameters.add(longestLimit);
    const own = userIds ? `"userId" = ANY(${userIds}::int[])` : 'TRUE';
    const supervisedBy = userIds ? `"supervisorUserId" = ANY(${userIds}::int[])` : '"supervisorUserId" IS NOT NULL';
    const userColumns =
      `COUNT(*)::int AS "sessions", ${minutesSql('SUM("ms")')} AS "minutes",` +
      ` ${minutesSql('MAX("ms")')} AS "longestSessionMinutes"`;

    const result = await this.result<UsageBreakdown>(
      `${sessions},
      "own" AS MATERIALIZED (
        SELECT *, "startTime" AT TIME ZONE ${zone} AS "local" FROM "sessions" WHERE ${own}
      )
      SELECT json_build_object(
        'totals', (SELECT json_build_object(
          'sessions', COUNT(*), 'minutes', ${minutesSql('SUM("ms")')},
          'activeMembers', COUNT(DISTINCT "userId"), 'resourcesUsed', COUNT(DISTINCT "resourceId"),
          'activeDays', COUNT(DISTINCT "local"::date), 'longestSessionMinutes', ${minutesSql('MAX("ms")')}
        ) FROM "own"),
        'users', ${jsonRowsSql(
          `SELECT "userId", ${userColumns}, COUNT(DISTINCT "local"::date)::int AS "activeDays",
            COUNT(DISTINCT "resourceId")::int AS "resourcesUsed"
          FROM "own" GROUP BY "userId" ORDER BY SUM("ms") DESC, MIN("startTime"), "userId"`,
        )},
        'resources', ${jsonRowsSql(
          `SELECT "resourceId", ${userColumns}, COUNT(DISTINCT "userId")::int AS "members"
          FROM "own" GROUP BY "resourceId" ORDER BY SUM("ms") DESC, MIN("startTime"), "resourceId"`,
        )},
        'months', ${jsonRowsSql(
          `SELECT to_char("local", 'YYYY-MM') AS "month", COUNT(*)::int AS "sessions",
            ${minutesSql('SUM("ms")')} AS "minutes" FROM "own" GROUP BY 1`,
        )},
        'weekdayHours', ${jsonRowsSql(
          `SELECT EXTRACT(ISODOW FROM "local")::int AS "weekday", EXTRACT(HOUR FROM "local")::int AS "hour",
            COUNT(*)::int AS "sessions" FROM "own" GROUP BY 1, 2 ORDER BY 1, 2`,
        )},
        'supervised', ${jsonRowsSql(
          `SELECT "supervisorUserId" AS "userId", COUNT(*)::int AS "sessions" FROM "sessions"
          WHERE ${supervisedBy} GROUP BY 1`,
        )},
        'longestSessions', ${jsonRowsSql(
          `SELECT "own"."userId", "own"."resourceId", "own"."startTime", ${minutesSql('"own"."ms"')} AS "minutes"
          FROM "own" JOIN "user" ON "user"."id" = "own"."userId" AND "user"."deletedAt" IS NULL
          ORDER BY "own"."ms" DESC, "own"."startTime", "own"."id" LIMIT ${limit}`,
        )}
      ) AS "result"`,
      parameters,
    );
    return {
      ...result,
      longestSessions: result.longestSessions.map((session) => ({
        ...session,
        startTime: new Date(session.startTime),
      })),
    };
  }

  async findFigures(scope: UsageSessionsScope): Promise<UsageFigures> {
    const parameters = new SqlParameters();
    const sessions = sessionsCte(scope, parameters);
    const own = scope.userIds ? `"userId" = ANY(${parameters.add(scope.userIds)}::int[])` : 'TRUE';
    return this.result(`${sessions} SELECT ${figuresSql()} AS "result" FROM "sessions" WHERE ${own}`, parameters);
  }

  async findUserFigures(scope: { start: Date; end: Date }) {
    const parameters = new SqlParameters();
    const sessions = sessionsCte(scope, parameters);
    return this.result<{ userId: number; sessions: number; minutes: number }[]>(
      `${sessions} SELECT ${jsonRowsSql(
        `SELECT "userId", COUNT(*)::int AS "sessions", ${minutesSql('SUM("ms")')} AS "minutes"
        FROM "sessions" WHERE "userId" IS NOT NULL GROUP BY "userId"`,
      )} AS "result"`,
      parameters,
    );
  }

  async findOverview({
    start,
    now,
    timeZone,
    userId,
    resourceLimit,
  }: Parameters<UsageStatisticsReader['findOverview']>[0]): Promise<UsageOverviewFigures> {
    const parameters = new SqlParameters();
    const sessions = sessionsCte({ start, end: now, userIds: userId === undefined ? undefined : [userId] }, parameters);
    const zone = parameters.add(timeZone);
    const localNow = `(${parameters.add(now)}::timestamptz AT TIME ZONE ${zone})`;
    const own = userId === undefined ? 'TRUE' : `"userId" = ${parameters.add(userId)}`;

    return this.result(
      `${sessions},
      "year" AS MATERIALIZED (
        SELECT *, "startTime" AT TIME ZONE ${zone} AS "local" FROM "sessions"
        WHERE ${own} AND EXTRACT(YEAR FROM "startTime" AT TIME ZONE ${zone}) = EXTRACT(YEAR FROM ${localNow})
      )
      SELECT json_build_object(
        'today', (SELECT ${figuresSql(`"local"::date = ${localNow}::date`)} FROM "year"),
        'year', (SELECT ${figuresSql()} FROM "year"),
        'topResources', ${jsonRowsSql(
          `SELECT "resourceId", COUNT(*)::int AS "sessions", ${minutesSql('SUM("ms")')} AS "minutes"
          FROM "year" GROUP BY "resourceId" ORDER BY SUM("ms") DESC, "resourceId"
          LIMIT ${parameters.add(resourceLimit)}`,
        )}
      ) AS "result"`,
      parameters,
    );
  }

  async countNewcomers(scope: UsageStatisticsScope): Promise<number> {
    const parameters = new SqlParameters();
    const conditions = [
      `"usageAction" = ${parameters.add(ResourceUsageAction.Usage)}`,
      `"lifecyclePending" = false`,
      `"userId" IS NOT NULL AND "endTime" IS NOT NULL`,
      ...resourceFilterSql('"resource_usage"."resourceId"', scope, parameters),
    ];
    const rows: { count: number }[] = await this.usages.query(
      `SELECT COUNT(*)::int AS "count" FROM (
        SELECT 1 FROM "resource_usage" WHERE ${conditions.join(' AND ')}
        GROUP BY "userId"
        HAVING MIN("startTime") BETWEEN ${parameters.add(scope.start)} AND ${parameters.add(scope.end)}
      ) "newcomer"`,
      parameters.values,
    );
    return rows[0].count;
  }

  async countIntroductionsGiven(scope: UsageStatisticsScope): Promise<Map<number, number>> {
    const parameters = new SqlParameters();
    // An automatic introduction after supervised sessions names its receiver as the performer; the supervisor is its tutor.
    const giver =
      'CASE WHEN "history"."performedByUserId" = "introduction"."receiverUserId"' +
      ' THEN "introduction"."tutorUserId" ELSE "history"."performedByUserId" END';
    const conditions = [
      `"history"."action" = ${parameters.add(IntroductionHistoryAction.GRANT)}`,
      `"history"."createdAt" BETWEEN ${parameters.add(scope.start)} AND ${parameters.add(scope.end)}`,
      // An administrator who grants an introduction to their own account did not teach anybody.
      `${giver} <> "introduction"."receiverUserId"`,
    ];
    // An introduction for a group counts for every resource in that group.
    if (scope.resourceGroupId !== undefined) {
      const inGroup = resourceFilterSql(
        '"introduction"."resourceId"',
        { resourceGroupId: scope.resourceGroupId },
        parameters,
      );
      conditions.push(
        `("introduction"."resourceGroupId" = ${parameters.add(scope.resourceGroupId)} OR ${inGroup.join(' AND ')})`,
      );
    }
    if (scope.resourceIds) {
      const ids = parameters.add(scope.resourceIds);
      conditions.push(
        `("introduction"."resourceId" = ANY(${ids}::int[]) OR "introduction"."resourceGroupId" IN (` +
          `SELECT "resourceGroupId" FROM "resource_groups_resource_group" WHERE "resourceId" = ANY(${ids}::int[])))`,
      );
    }
    if (scope.userIds) conditions.push(`${giver} = ANY(${parameters.add(scope.userIds)}::int[])`);
    const rows: CountRow[] = await this.introductionHistory.query(
      `SELECT ${giver} AS "userId", COUNT(*)::int AS "count"
      FROM "resource_introduction_history_item" "history"
      JOIN "resource_introduction" "introduction" ON "introduction"."id" = "history"."introductionId"
      WHERE ${conditions.join(' AND ')}
      GROUP BY 1`,
      parameters.values,
    );
    return toCounts(rows);
  }

  async countMaintenancesCompleted(scope: UsageStatisticsScope): Promise<Map<number | null, number>> {
    const parameters = new SqlParameters();
    const conditions = [
      `"completedAt" BETWEEN ${parameters.add(scope.start)} AND ${parameters.add(scope.end)}`,
      ...resourceFilterSql('"resource_maintenance"."resourceId"', scope, parameters),
    ];
    if (scope.userIds) conditions.push(`"completedByUserId" = ANY(${parameters.add(scope.userIds)}::int[])`);
    const rows: CountRow<number | null>[] = await this.maintenances.query(
      `SELECT "completedByUserId" AS "userId", COUNT(*)::int AS "count" FROM "resource_maintenance"
      WHERE ${conditions.join(' AND ')} GROUP BY 1`,
      parameters.values,
    );
    return toCounts(rows);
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

  /** Runs a query that returns one JSON value in the column `result`. */
  private async result<T>(sql: string, parameters: SqlParameters): Promise<T> {
    const rows: { result: T }[] = await this.usages.query(sql, parameters.values);
    return rows[0].result;
  }
}

interface CountRow<TUserId = number> {
  userId: TUserId;
  count: number;
}

function toCounts<TUserId>(rows: CountRow<TUserId>[]): Map<TUserId, number> {
  return new Map(rows.map((row) => [row.userId, row.count]));
}
