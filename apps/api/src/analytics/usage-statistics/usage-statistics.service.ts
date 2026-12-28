import { Inject, Injectable } from '@nestjs/common';
import type { UserSummary } from '@attraccess/application-models';
import {
  CommunityComparisonDto,
  HelperStatisticsDto,
  MonthlyUsageStatisticsDto,
  MyResourceStatisticsDto,
  MyUsageStatisticsDto,
  UsageOverviewDto,
  UsageStatisticsDto,
  UsageStatisticsPeriodDto,
  WeekdayHourStatisticsDto,
} from './dtos/usageStatistics.dto';
import { MyUsageStatisticsQueryDto, UsageStatisticsQueryDto } from './dtos/usageStatisticsQuery.dto';
import { USAGE_STATISTICS_READER, UsageStatisticsReader } from './usage-statistics-reader.port';
import {
  countDistinct,
  createLocalStartReader,
  groupBy,
  LocalStart,
  median,
  percentAbove,
  roundTo,
  StatisticsSession,
  sumMinutes,
  toSessions,
  totalsOf,
} from './usage-statistics';

type LocalStartReader = (date: Date) => LocalStart;

export const LONGEST_SESSIONS_LIMIT = 10;

export const TOP_RESOURCES_LIMIT = 5;

const MS_PER_DAY = 24 * 60 * 60_000;

/** With fewer active people, a member could work out what one other person did. */
export const MIN_MEMBERS_FOR_COMPARISON = 5;

/**
 * Exact figures would give single sessions away: two ranges that differ by an hour differ by what one person did in
 * it. So the comparison has no totals, and everything in it is rounded.
 */
const COMPARISON_STEPS = { members: 5, sessions: 1, minutes: 60, percent: 10 };

/** A shorter range would show members who was in the workshop on a given day. 28 days fit every full month. */
export const MIN_COMPARISON_DURATION_MS = 27.5 * 24 * 60 * 60_000;

@Injectable()
export class UsageStatisticsService {
  public constructor(@Inject(USAGE_STATISTICS_READER) private readonly reader: UsageStatisticsReader) {}

  /** The figures of everybody, with names. Only for people who may export the usage reports. */
  public async getStatistics(query: UsageStatisticsQueryDto): Promise<UsageStatisticsDto> {
    const { start, end, resourceGroupId } = query;
    const scope = { start, end, resourceGroupId };
    // The reader includes both ends, so the range before must stop one millisecond earlier.
    const previousScope = {
      start: new Date(start.getTime() - (end.getTime() - start.getTime()) - 1),
      end: new Date(start.getTime() - 1),
      resourceGroupId,
    };
    const [records, previousRecords, newcomers, introductions, maintenances] = await Promise.all([
      this.reader.findRecords(scope),
      this.reader.findRecords(previousScope),
      this.reader.countNewcomers(scope),
      this.reader.countIntroductionsGiven(scope),
      this.reader.countMaintenancesCompleted(scope),
    ]);
    const sessions = withoutLongerThan(toSessions(records), query.maxSessionHours);
    const supervised = groupBy(sessions, (session) => session.supervisorUserId);
    const localStart = createLocalStartReader(query.timeZone);

    const [users, resourceNames] = await Promise.all([
      this.reader.findActiveUsers(
        distinctIds([
          ...sessions.map((session) => session.userId),
          ...supervised.keys(),
          ...introductions.keys(),
          ...maintenances.keys(),
        ]),
      ),
      this.reader.findResourceNames(distinctIds(sessions.map((session) => session.resourceId))),
    ]);

    return {
      summary: {
        ...periodOf(sessions),
        resourcesUsed: countDistinct(sessions, (session) => session.resourceId),
        newcomers,
        introductions: sum(introductions.values()),
        maintenances: sum(maintenances.values()),
        previous: periodOf(withoutLongerThan(toSessions(previousRecords), query.maxSessionHours)),
      },
      members: membersOf(sessions, users, localStart),
      helpers: helpersOf(users, { introductions, maintenances, supervised }),
      longestSessions: sessions
        .flatMap((session) => {
          const user = userOf(session, users);
          return user ? [{ session, user }] : [];
        })
        .sort((a, b) => b.session.minutes - a.session.minutes)
        .slice(0, LONGEST_SESSIONS_LIMIT)
        .map(({ session, user }) => ({
          user,
          resourceId: session.resourceId,
          resourceName: resourceNames.get(session.resourceId) ?? '',
          startTime: session.startTime,
          minutes: session.minutes,
        })),
      resources: [...groupBy(sessions, (session) => session.resourceId)]
        .map(([resourceId, ofResource]) => ({
          resourceId,
          resourceName: resourceNames.get(resourceId) ?? '',
          sessions: ofResource.length,
          minutes: sumMinutes(ofResource),
          members: countDistinct(ofResource, (session) => session.userId),
          longestSessionMinutes: totalsOf(ofResource, localStart).longestSessionMinutes,
        }))
        .sort((a, b) => b.minutes - a.minutes),
      months: monthsOf(sessions, start, end, localStart),
      weekdayHours: weekdayHoursOf(sessions, localStart),
    };
  }

  /** The caller's own figures, compared with the anonymous community. */
  public async getMyStatistics(userId: number, query: MyUsageStatisticsQueryDto): Promise<MyUsageStatisticsDto> {
    const { start, end } = query;
    const sessions = toSessions(await this.reader.findRecords({ start, end }));
    const own = sessions.filter((session) => session.userId === userId);
    const localStart = createLocalStartReader(query.timeZone);

    return {
      ...totalsOf(own, localStart),
      resources: await this.resourcesByHours(own),
      months: monthsOf(own, start, end, localStart),
      community:
        end.getTime() - start.getTime() < MIN_COMPARISON_DURATION_MS ? null : communityComparison(sessions, own),
    };
  }

  /** Today and this calendar year in the time zone: of one person, or of everybody without `userId`. */
  public async getOverview(timeZone: string, userId?: number): Promise<UsageOverviewDto> {
    const localStart = createLocalStartReader(timeZone);
    const now = new Date();
    const today = localStart(now).day;
    const year = today.slice(0, 4);
    // No time zone is more than a day from UTC, so this covers the local year; the filter below cuts it exactly.
    const start = new Date(Date.parse(`${year}-01-01T00:00:00Z`) - MS_PER_DAY);
    const sessions = toSessions(await this.reader.findRecords({ start, end: now, userId }))
      .map((session) => ({ session, day: localStart(session.startTime).day }))
      .filter(({ day }) => day.startsWith(year));
    const ofYear = sessions.map(({ session }) => session);

    return {
      today: periodOf(sessions.filter(({ day }) => day === today).map(({ session }) => session)),
      year: periodOf(ofYear),
      topResources: await this.resourcesByHours(ofYear, TOP_RESOURCES_LIMIT),
    };
  }

  private async resourcesByHours(sessions: StatisticsSession[], limit?: number): Promise<MyResourceStatisticsDto[]> {
    const resources = [...groupBy(sessions, (session) => session.resourceId)]
      .map(([resourceId, ofResource]) => ({
        resourceId,
        sessions: ofResource.length,
        minutes: sumMinutes(ofResource),
      }))
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, limit);
    const names = await this.reader.findResourceNames(resources.map(({ resourceId }) => resourceId));
    return resources.map((resource) => ({ ...resource, resourceName: names.get(resource.resourceId) ?? '' }));
  }
}

function withoutLongerThan(sessions: StatisticsSession[], maxHours: number | undefined): StatisticsSession[] {
  return maxHours === undefined ? sessions : sessions.filter(({ minutes }) => minutes <= maxHours * 60);
}

function distinctIds(ids: (number | null)[]): number[] {
  return [...new Set(ids.filter((id) => id !== null))];
}

function sum(values: Iterable<number>): number {
  return [...values].reduce((total, value) => total + value, 0);
}

function userOf(session: StatisticsSession, users: Map<number, UserSummary>): UserSummary | undefined {
  return session.userId === null ? undefined : users.get(session.userId);
}

function periodOf(sessions: StatisticsSession[]): UsageStatisticsPeriodDto {
  return {
    sessions: sessions.length,
    minutes: sumMinutes(sessions),
    activeMembers: countDistinct(sessions, (session) => session.userId),
  };
}

function membersOf(sessions: StatisticsSession[], users: Map<number, UserSummary>, localStart: LocalStartReader) {
  return [...groupBy(sessions, (session) => session.userId)]
    .flatMap(([userId, ofUser]) => {
      const user = userId === null ? undefined : users.get(userId);
      if (!user) return [];
      return [
        {
          user,
          ...totalsOf(ofUser, localStart),
          resourcesUsed: countDistinct(ofUser, (session) => session.resourceId),
        },
      ];
    })
    .sort((a, b) => b.minutes - a.minutes);
}

function helpersOf(
  users: Map<number, UserSummary>,
  counts: {
    introductions: Map<number, number>;
    maintenances: Map<number | null, number>;
    supervised: Map<number | null, StatisticsSession[]>;
  },
): HelperStatisticsDto[] {
  const total = (helper: HelperStatisticsDto) => helper.introductions + helper.supervisedSessions + helper.maintenances;
  return [...users.values()]
    .map((user) => ({
      user,
      introductions: counts.introductions.get(user.id) ?? 0,
      supervisedSessions: counts.supervised.get(user.id)?.length ?? 0,
      maintenances: counts.maintenances.get(user.id) ?? 0,
    }))
    .filter((helper) => total(helper) > 0)
    .sort((a, b) => total(b) - total(a));
}

function monthsOf(
  sessions: StatisticsSession[],
  start: Date,
  end: Date,
  localStart: LocalStartReader,
): MonthlyUsageStatisticsDto[] {
  const byMonth = groupBy(sessions, (session) => localStart(session.startTime).month);
  const last = localStart(end).month;
  const months: MonthlyUsageStatisticsDto[] = [];
  let [year, month] = localStart(start).month.split('-').map(Number);
  for (;;) {
    const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    if (key > last) return months;
    const ofMonth = byMonth.get(key) ?? [];
    months.push({ month: key, sessions: ofMonth.length, minutes: sumMinutes(ofMonth) });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}

function weekdayHoursOf(sessions: StatisticsSession[], localStart: LocalStartReader): WeekdayHourStatisticsDto[] {
  const starts = sessions.map((session) => localStart(session.startTime));
  return [...groupBy(starts, ({ weekday, hour }) => weekday * 24 + hour).values()]
    .map((group) => ({ weekday: group[0].weekday, hour: group[0].hour, sessions: group.length }))
    .sort((a, b) => a.weekday - b.weekday || a.hour - b.hour);
}

function communityComparison(all: StatisticsSession[], own: StatisticsSession[]): CommunityComparisonDto | null {
  const byUser = groupBy(
    all.filter((session) => session.userId !== null),
    (session) => session.userId,
  );
  // Counts the others, so the caller's own sessions cannot lift a small group over the limit.
  const others = byUser.size - (own.length > 0 ? 1 : 0);
  if (others < MIN_MEMBERS_FOR_COMPARISON) return null;

  const sessionCounts = [...byUser.values()].map((sessions) => sessions.length);
  const minutes = [...byUser.values()].map(sumMinutes);
  return {
    activeMembersAtLeast: Math.floor(byUser.size / COMPARISON_STEPS.members) * COMPARISON_STEPS.members,
    medianSessions: roundTo(median(sessionCounts), COMPARISON_STEPS.sessions),
    medianMinutes: roundTo(median(minutes), COMPARISON_STEPS.minutes),
    moreSessionsThanPercent:
      own.length === 0 ? 0 : roundTo(percentAbove(own.length, sessionCounts), COMPARISON_STEPS.percent),
    moreMinutesThanPercent:
      own.length === 0 ? 0 : roundTo(percentAbove(sumMinutes(own), minutes), COMPARISON_STEPS.percent),
  };
}
