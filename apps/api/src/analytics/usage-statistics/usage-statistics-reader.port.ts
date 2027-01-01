import type { UserSummary } from '@attraccess/application-models';

/** Which sessions, introductions and maintenances count. An undefined filter leaves everything in. */
export interface UsageStatisticsScope {
  start: Date;
  end: Date;
  /** Only resources of this group. */
  resourceGroupId?: number;
  /** Only these resources. Together with a group, a resource must match both. */
  resourceIds?: number[];
  /** Only what these people did: their sessions, and what they introduced, supervised or maintained. */
  userIds?: number[];
}

export interface UsageSessionsScope extends UsageStatisticsScope {
  /** Leaves out sessions longer than this, measured over all their parts. */
  maxSessionHours?: number;
}

export interface UsageFigures {
  sessions: number;
  minutes: number;
  /** People with a session; deleted accounts count. */
  activeMembers: number;
}

export interface UsageTotals extends UsageFigures {
  resourcesUsed: number;
  activeDays: number;
  longestSessionMinutes: number;
}

export interface UserUsage {
  /** Null for sessions without an account. */
  userId: number | null;
  sessions: number;
  minutes: number;
  activeDays: number;
  longestSessionMinutes: number;
  resourcesUsed: number;
}

export interface ResourceUsageFigures {
  resourceId: number;
  sessions: number;
  minutes: number;
  members: number;
  longestSessionMinutes: number;
}

export interface UsageBreakdown {
  totals: UsageTotals;
  /** Most minutes first. */
  users: UserUsage[];
  /** Most minutes first. */
  resources: ResourceUsageFigures[];
  /** YYYY-MM; only months with a session. */
  months: { month: string; sessions: number; minutes: number }[];
  /** Weekday 1 (Monday) to 7 (Sunday); only hours with a session. */
  weekdayHours: { weekday: number; hour: number; sessions: number }[];
  /** Sessions each person supervised, whoever held them. */
  supervised: { userId: number; sessions: number }[];
  /** Longest first; only sessions of existing accounts. */
  longestSessions: { userId: number; resourceId: number; startTime: Date; minutes: number }[];
}

export interface UsageOverviewFigures {
  today: UsageFigures;
  year: UsageFigures;
  /** Most minutes this year first. */
  topResources: { resourceId: number; minutes: number }[];
}

export const USAGE_STATISTICS_READER = Symbol.for('attraccess.analytics.usage-statistics-reader');

/**
 * A session is a finished usage that started in the scope; the records a project switch split it into count as one,
 * and it belongs to the moment the whole session started. Door actions and pending records never count. Days, months
 * and hours are those of the given IANA time zone.
 */
export interface UsageStatisticsReader {
  findBreakdown(scope: UsageSessionsScope, timeZone: string, longestLimit: number): Promise<UsageBreakdown>;
  findFigures(scope: UsageSessionsScope): Promise<UsageFigures>;
  /** Sessions and minutes of every person, for the anonymous comparison. */
  findUserFigures(scope: { start: Date; end: Date }): Promise<{ userId: number; sessions: number; minutes: number }[]>;
  findOverview(options: {
    start: Date;
    now: Date;
    timeZone: string;
    userId?: number;
    resourceLimit: number;
  }): Promise<UsageOverviewFigures>;
  /** Members whose first ever session on the resources of the scope started in it. */
  countNewcomers(scope: Omit<UsageStatisticsScope, 'userIds'>): Promise<number>;
  /** Introductions given in the scope, per person who gave them; an automatic one counts for its tutor. */
  countIntroductionsGiven(scope: UsageStatisticsScope): Promise<Map<number, number>>;
  /** Maintenances finished in the scope, per person who finished them; null when nobody was recorded. */
  countMaintenancesCompleted(scope: UsageStatisticsScope): Promise<Map<number | null, number>>;
  /** Names of existing accounts; deleted accounts are left out. */
  findActiveUsers(userIds: number[]): Promise<Map<number, UserSummary>>;
  /** Names of resources, deleted ones included. */
  findResourceNames(resourceIds: number[]): Promise<Map<number, string>>;
}
