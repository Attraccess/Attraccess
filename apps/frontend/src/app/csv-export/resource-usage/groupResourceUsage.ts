import { formatUserDisplayName } from '@attraccess/shared';
import type { ResourceUsageExportRowDto } from '@attraccess/react-query-client';
import type { OperatingDurationSummary } from './operating-duration';
import { durationMsForSession } from './resourceUsageColumns';

/** One row of the grouped resource usage export: every loaded session of one user on one resource. */
export type GroupedResourceUsageRow = {
  /** The group key, `${userId ?? 'none'}:${resourceId}`. */
  id: string;
  resourceId: number;
  resource: ResourceUsageExportRowDto['resource'];
  userId: ResourceUsageExportRowDto['userId'];
  user: ResourceUsageExportRowDto['user'];
  userEmail: ResourceUsageExportRowDto['userEmail'];
  sessionCount: number;
  usageInMinutes: number;
  sessionDurationMs: number;
  /** Empty when the resource has no operating data. */
  operatingDurationMs: number | '';
  firstStartTime: string;
  /** Null while any session of the group is still open. */
  lastEndTime: string | null;
};

interface GroupResourceUsageInput {
  /** End of the exported range; open sessions are measured up to this instant. */
  end: Date;
  operatingDurations: Record<number, OperatingDurationSummary> | undefined;
  attributedDurations: Map<number, Map<number, number>>;
}

function groupKey(item: ResourceUsageExportRowDto): string {
  return `${item.userId ?? 'none'}:${item.resourceId}`;
}

/**
 * A record that continues a loaded record (a project split) belongs to that session. A continuation
 * whose first part started before the range is the only part exported, so it counts as the session.
 */
function startsSession(item: ResourceUsageExportRowDto, loadedIds: Set<number>): boolean {
  return item.previousUsageId === null || item.previousUsageId === undefined || !loadedIds.has(item.previousUsageId);
}

function earlierStart(current: string, next: string): string {
  return Date.parse(next) < Date.parse(current) ? next : current;
}

function laterEnd(current: string | null, next: string | null | undefined): string | null {
  if (current === null || !next) return null;
  return Date.parse(next) > Date.parse(current) ? next : current;
}

function newGroup(item: ResourceUsageExportRowDto, input: GroupResourceUsageInput): GroupedResourceUsageRow {
  return {
    id: groupKey(item),
    resourceId: item.resourceId,
    resource: item.resource,
    userId: item.userId,
    user: item.user,
    userEmail: item.userEmail,
    sessionCount: 0,
    usageInMinutes: 0,
    sessionDurationMs: 0,
    operatingDurationMs: input.operatingDurations?.[item.resourceId]?.operatingDataAvailable ? 0 : '',
    firstStartTime: item.startTime,
    lastEndTime: item.endTime ?? null,
  };
}

function addToGroup(
  group: GroupedResourceUsageRow,
  item: ResourceUsageExportRowDto,
  input: GroupResourceUsageInput,
  loadedIds: Set<number>,
) {
  if (startsSession(item, loadedIds)) group.sessionCount += 1;
  group.usageInMinutes += item.usageInMinutes;
  group.sessionDurationMs += durationMsForSession(item, input.end);
  if (group.operatingDurationMs !== '') {
    group.operatingDurationMs += input.attributedDurations.get(item.resourceId)?.get(item.id) ?? 0;
  }
  group.firstStartTime = earlierStart(group.firstStartTime, item.startTime);
  group.lastEndTime = laterEnd(group.lastEndTime, item.endTime);
}

/** Empty text sorts last. */
function compareText(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b);
}

function userName(row: GroupedResourceUsageRow): string {
  return row.user ? formatUserDisplayName(row.user) : '';
}

/** Missing ids sort last. */
function compareIds(a: number | null | undefined, b: number | null | undefined): number {
  return (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER);
}

function compareGroups(a: GroupedResourceUsageRow, b: GroupedResourceUsageRow): number {
  return (
    compareText(a.resource?.name ?? '', b.resource?.name ?? '') ||
    compareText(userName(a), userName(b)) ||
    compareIds(a.resourceId, b.resourceId) ||
    compareIds(a.userId, b.userId)
  );
}

/**
 * Collapses the loaded sessions into one row per (user, resource), summing the durations and counting
 * sessions (a session split by a project switch counts once). Sorted by resource name, then user.
 */
export function groupResourceUsage(
  items: ResourceUsageExportRowDto[],
  input: GroupResourceUsageInput,
): GroupedResourceUsageRow[] {
  const loadedIds = new Set(items.map((item) => item.id));
  const groups = new Map<string, GroupedResourceUsageRow>();
  for (const item of items) {
    const key = groupKey(item);
    const group = groups.get(key) ?? newGroup(item, input);
    groups.set(key, group);
    addToGroup(group, item, input, loadedIds);
  }
  return [...groups.values()].sort(compareGroups);
}
