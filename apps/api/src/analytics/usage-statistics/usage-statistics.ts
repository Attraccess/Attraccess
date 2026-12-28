import type { UsageStatisticsRecord } from './usage-statistics-reader.port';

const MS_PER_MINUTE = 60_000;

/** One session: the records a project switch split it into are joined again. */
export interface StatisticsSession {
  userId: number | null;
  resourceId: number;
  supervisorUserId: number | null;
  startTime: Date;
  minutes: number;
}

export interface UsageTotals {
  sessions: number;
  minutes: number;
  activeDays: number;
  longestSessionMinutes: number;
}

export interface LocalStart {
  /** YYYY-MM-DD */
  day: string;
  /** YYYY-MM */
  month: string;
  /** 1 (Monday) to 7 (Sunday) */
  weekday: number;
  /** 0 to 23 */
  hour: number;
}

/** Joins split records into sessions and leaves out running ones. Expects the records oldest first. */
export function toSessions(records: UsageStatisticsRecord[]): StatisticsSession[] {
  const sessionByRecordId = new Map<number, StatisticsSession>();
  const sessions = new Set<StatisticsSession>();
  for (const record of records) {
    const end = record.endTime ?? record.startTime;
    const minutes = Math.max(0, end.getTime() - record.startTime.getTime()) / MS_PER_MINUTE;
    const continued = record.previousUsageId === null ? undefined : sessionByRecordId.get(record.previousUsageId);
    if (continued) {
      if (record.endTime === null) sessions.delete(continued);
      continued.minutes += minutes;
      sessionByRecordId.set(record.id, continued);
      continue;
    }
    const session: StatisticsSession = {
      userId: record.userId,
      resourceId: record.resourceId,
      supervisorUserId: record.supervisorUserId,
      startTime: record.startTime,
      minutes,
    };
    if (record.endTime !== null) sessions.add(session);
    sessionByRecordId.set(record.id, session);
  }
  return [...sessions];
}

/** Reads the wall clock of a time zone. One formatter per call site, since creating one is expensive. */
export function createLocalStartReader(timeZone: string): (date: Date) => LocalStart {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
  });
  return (date) => {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
    const month = `${parts.year}-${parts.month}`;
    const day = `${month}-${parts.day}`;
    return { day, month, weekday: new Date(`${day}T00:00:00Z`).getUTCDay() || 7, hour: Number(parts.hour) };
  };
}

export function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export function totalsOf(sessions: StatisticsSession[], localStart: (date: Date) => LocalStart): UsageTotals {
  return {
    sessions: sessions.length,
    minutes: sumMinutes(sessions),
    activeDays: new Set(sessions.map((session) => localStart(session.startTime).day)).size,
    longestSessionMinutes: sessions.reduce((longest, { minutes }) => Math.max(longest, minutes), 0),
  };
}

export function sumMinutes(sessions: StatisticsSession[]): number {
  return sessions.reduce((sum, { minutes }) => sum + minutes, 0);
}

export function countDistinct<T, K>(items: T[], keyOf: (item: T) => K | null): number {
  return new Set(items.map(keyOf).filter((key) => key !== null)).size;
}

/** The nearest multiple of `step`. */
export function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Share of the others (0 to 100) whose value is below the own one. `values` includes the own value once. */
export function percentAbove(own: number, values: number[]): number {
  if (values.length < 2) return 0;
  return Math.round((values.filter((value) => value < own).length / (values.length - 1)) * 100);
}
