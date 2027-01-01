import { Inject, Injectable, Optional } from '@nestjs/common';
import { LicenseService } from '../../license/license.service';
import { isMaintenanceLicensed } from '../../resources/maintenances/maintenance-license';
import type { UserSummary } from '@attraccess/application-models';
import { communityComparison, MIN_COMPARISON_DURATION_MS } from './community-comparison';
import type {
  HelperStatisticsDto,
  MemberUsageStatisticsDto,
  MonthlyUsageStatisticsDto,
  UsageOverviewDto,
  UsageStatisticsDto,
} from './dtos/usageStatistics.dto';
import type { MyUsageStatisticsQueryDto } from './dtos/usageStatisticsQuery.dto';
import { UsageBreakdown, USAGE_STATISTICS_READER, UsageStatisticsReader } from './usage-statistics-reader.port';
import { createMonthReader, localYear } from './usage-statistics';

export const LONGEST_SESSIONS_LIMIT = 10;

export const TOP_RESOURCES_LIMIT = 5;

const MS_PER_DAY = 24 * 60 * 60_000;

@Injectable()
export class UsageStatisticsService {
  public constructor(
    @Inject(USAGE_STATISTICS_READER) private readonly reader: UsageStatisticsReader,
    @Optional() private readonly license?: LicenseService,
  ) {}

  /**
   * The figures of the selected people, of everybody without `userIds`. The caller decides who may ask for whom. With
   * exactly one person, nothing but the anonymous comparison is about anybody else.
   */
  public async getStatistics(query: MyUsageStatisticsQueryDto, userIds?: number[]): Promise<UsageStatisticsDto> {
    const { start, end, resourceGroupId, resourceIds, maxSessionHours, timeZone } = query;
    const selected = userIds && [...new Set(userIds)];
    const filters = { resourceGroupId, resourceIds, userIds: selected };
    const scope = { start, end, ...filters };
    // The reader includes both ends, so the range before must stop one millisecond earlier.
    const previousScope = {
      start: new Date(start.getTime() - (end.getTime() - start.getTime()) - 1),
      end: new Date(start.getTime() - 1),
      ...filters,
      maxSessionHours,
    };
    // A filtered comparison could single a person out, for example on a resource only a few people use.
    const compared =
      selected?.length === 1 &&
      resourceGroupId === undefined &&
      resourceIds === undefined &&
      maxSessionHours === undefined &&
      comparableDuration(start, end) >= MIN_COMPARISON_DURATION_MS
        ? selected[0]
        : undefined;

    const [breakdown, previous, newcomers, introductions, maintenances, everybody] = await Promise.all([
      this.reader.findBreakdown({ ...scope, maxSessionHours }, timeZone, LONGEST_SESSIONS_LIMIT),
      this.reader.findFigures(previousScope),
      selected ? null : this.reader.countNewcomers(scope),
      this.reader.countIntroductionsGiven(scope),
      this.countMaintenances(scope),
      compared === undefined ? null : this.reader.findUserFigures({ start, end }),
    ]);
    const supervised = new Map(breakdown.supervised.map(({ userId, sessions }) => [userId, sessions]));

    const [users, resourceNames] = await Promise.all([
      this.reader.findActiveUsers(
        distinctIds([
          ...breakdown.users.map(({ userId }) => userId),
          ...breakdown.longestSessions.map(({ userId }) => userId),
          ...supervised.keys(),
          ...introductions.keys(),
          ...maintenances.keys(),
          ...(selected ?? []),
        ]),
      ),
      this.reader.findResourceNames(
        distinctIds([
          ...breakdown.resources.map(({ resourceId }) => resourceId),
          ...breakdown.longestSessions.map(({ resourceId }) => resourceId),
        ]),
      ),
    ]);

    return {
      summary: {
        ...breakdown.totals,
        newcomers,
        introductions: sum(introductions.values()),
        supervisedSessions: sum(supervised.values()),
        maintenances: sum(maintenances.values()),
        previous,
      },
      members: membersOf(breakdown, users, selected),
      helpers: helpersOf(users, { introductions, maintenances, supervised }),
      longestSessions: breakdown.longestSessions.flatMap(({ userId, ...session }) => {
        const user = users.get(userId);
        return user ? [{ ...session, user, resourceName: resourceNames.get(session.resourceId) ?? '' }] : [];
      }),
      resources: breakdown.resources.map((resource) => ({
        ...resource,
        resourceName: resourceNames.get(resource.resourceId) ?? '',
      })),
      months: monthsOf(breakdown.months, start, end, timeZone),
      weekdayHours: breakdown.weekdayHours,
      community:
        compared !== undefined && everybody && users.has(compared) ? communityComparison(everybody, compared) : null,
    };
  }

  /** Today and this calendar year in the time zone: of one person, or of everybody without `userId`. */
  public async getOverview(timeZone: string, userId?: number): Promise<UsageOverviewDto> {
    const now = new Date();
    // No time zone is more than a day from UTC, so this covers the local year; the reader cuts it exactly.
    const start = new Date(Date.parse(`${localYear(now, timeZone)}-01-01T00:00:00Z`) - MS_PER_DAY);
    const { today, year, topResources } = await this.reader.findOverview({
      start,
      now,
      timeZone,
      userId,
      resourceLimit: TOP_RESOURCES_LIMIT,
    });
    const names = await this.reader.findResourceNames(topResources.map(({ resourceId }) => resourceId));
    return {
      today,
      year,
      topResources: topResources.map((resource) => ({
        ...resource,
        resourceName: names.get(resource.resourceId) ?? '',
      })),
    };
  }

  /** Finished maintenances show only while the maintenance module is there. */
  private async countMaintenances(
    scope: Parameters<UsageStatisticsReader['countMaintenancesCompleted']>[0],
  ): ReturnType<UsageStatisticsReader['countMaintenancesCompleted']> {
    if (this.license && !(await isMaintenanceLicensed(this.license))) return new Map();
    return this.reader.countMaintenancesCompleted(scope);
  }
}

/** Days to come do not count: they would turn the last few hours into a long range. Today counts in full. */
function comparableDuration(start: Date, end: Date): number {
  return Math.min(end.getTime(), Date.now() + MS_PER_DAY) - start.getTime();
}

function distinctIds(ids: (number | null)[]): number[] {
  return [...new Set(ids.filter((id) => id !== null))];
}

function sum(values: Iterable<number>): number {
  return [...values].reduce((total, value) => total + value, 0);
}

/** Everybody with a session, most hours first; selected people are all listed, those without a session with zeros. */
function membersOf(
  { users: usage }: UsageBreakdown,
  users: Map<number, UserSummary>,
  selected: number[] | undefined,
): MemberUsageStatisticsDto[] {
  const members = usage.flatMap(({ userId, ...figures }) => {
    const user = userId === null ? undefined : users.get(userId);
    return user ? [{ ...figures, user }] : [];
  });
  const listed = new Set(members.map(({ user }) => user.id));
  const idle = (selected ?? []).flatMap((userId) => {
    const user = listed.has(userId) ? undefined : users.get(userId);
    return user ? [{ user, sessions: 0, minutes: 0, activeDays: 0, longestSessionMinutes: 0, resourcesUsed: 0 }] : [];
  });
  return [...members, ...idle];
}

function helpersOf(
  users: Map<number, UserSummary>,
  counts: {
    introductions: Map<number, number>;
    maintenances: Map<number | null, number>;
    supervised: Map<number, number>;
  },
): HelperStatisticsDto[] {
  const total = (helper: HelperStatisticsDto) => helper.introductions + helper.supervisedSessions + helper.maintenances;
  return [...users.values()]
    .map((user) => ({
      user,
      introductions: counts.introductions.get(user.id) ?? 0,
      supervisedSessions: counts.supervised.get(user.id) ?? 0,
      maintenances: counts.maintenances.get(user.id) ?? 0,
    }))
    .filter((helper) => total(helper) > 0)
    .sort((a, b) => total(b) - total(a));
}

/** Every month of the range, also those without a session. */
function monthsOf(
  withSessions: MonthlyUsageStatisticsDto[],
  start: Date,
  end: Date,
  timeZone: string,
): MonthlyUsageStatisticsDto[] {
  const byMonth = new Map(withSessions.map((entry) => [entry.month, entry]));
  const monthOf = createMonthReader(timeZone);
  const monthNumberOf = (date: Date) => {
    const [year, month] = monthOf(date).split('-').map(Number);
    return year * 12 + month - 1;
  };
  const first = monthNumberOf(start);
  return Array.from({ length: monthNumberOf(end) - first + 1 }, (_, index) => {
    const year = Math.floor((first + index) / 12);
    const month = `${year}-${String(((first + index) % 12) + 1).padStart(2, '0')}`;
    return byMonth.get(month) ?? { month, sessions: 0, minutes: 0 };
  });
}
