import type { UserSummary } from '@attraccess/application-models';

export interface UsageStatisticsScope {
  start: Date;
  end: Date;
  /** Only machines of this resource group; every machine when undefined. */
  resourceGroupId?: number;
}

export interface UsageRecordsScope extends UsageStatisticsScope {
  /** Only sessions of this person; everybody's when undefined. */
  userId?: number;
}

/** One usage record. A session whose project was switched is several records linked by `previousUsageId`. */
export interface UsageStatisticsRecord {
  id: number;
  previousUsageId: number | null;
  userId: number | null;
  resourceId: number;
  supervisorUserId: number | null;
  startTime: Date;
  /** Null while this part of the session is running. */
  endTime: Date | null;
}

export const USAGE_STATISTICS_READER = Symbol.for('attraccess.analytics.usage-statistics-reader');

export interface UsageStatisticsReader {
  /**
   * Usage records (no door actions, no pending ones) of the sessions that started in the scope, oldest first. The parts
   * of a session belong to the day the whole session started on, so they are never torn apart.
   */
  findRecords(scope: UsageRecordsScope): Promise<UsageStatisticsRecord[]>;
  /** Members whose first ever session started in the scope. */
  countNewcomers(scope: UsageStatisticsScope): Promise<number>;
  /** Introductions given in the scope, per person who gave them; an automatic one counts for its tutor. */
  countIntroductionsGiven(scope: UsageStatisticsScope): Promise<Map<number, number>>;
  /** Maintenances finished in the scope, per person who finished them; null when nobody was recorded. */
  countMaintenancesCompleted(scope: UsageStatisticsScope): Promise<Map<number | null, number>>;
  /** Names of existing accounts; deleted accounts are left out. */
  findActiveUsers(userIds: number[]): Promise<Map<number, UserSummary>>;
  /** Names of machines, deleted ones included. */
  findResourceNames(resourceIds: number[]): Promise<Map<number, string>>;
}
