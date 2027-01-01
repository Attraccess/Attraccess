// What the access list of the user page shows: groups with their status and counts, and why a resource may be used.
// FEATURE: user page access overview
import type { AccessGroupDto, AccessResourceDto, UserResourceAccessDto } from '@attraccess/react-query-client';

/** The row for resources of no group the viewer can see. */
export const UNGROUPED_ID = 0;

export type GroupStatus = 'retraining' | 'whole' | 'some' | 'all' | 'none';

export type GroupAction =
  /** Grants the group again. */
  | 'renew'
  /** Opens the group: only single resources need something. */
  | 'show'
  | 'grant'
  /** History and revoke, in a menu. */
  | 'menu';

export type StatusFilter = 'all' | 'retraining' | 'some' | 'whole' | 'none';

export const STATUS_FILTERS: StatusFilter[] = ['all', 'retraining', 'some', 'whole', 'none'];

export interface AccessGroupRow {
  id: number;
  /** Empty for the ungrouped row, which the page names itself. */
  name: string;
  status: GroupStatus;
  action: GroupAction;
  /** The user's introduction to the group itself, current or revoked. */
  introduction: AccessGroupDto['introduction'];
  resources: AccessResourceDto[];
  introducedCount: number;
}

/** Introduced to the resource itself or to a group of it; being introducer or maintainer is no introduction. */
export function isIntroduced(resource: AccessResourceDto): boolean {
  return !!resource.introduction?.isGranted || resource.groupIntroductions.some((entry) => entry.isGranted);
}

/** The day of the latest revocation, of the resource itself or of a group of it; null while it is introduced. */
export function revokedSince(resource: AccessResourceDto): string | null {
  if (isIntroduced(resource)) return null;
  const dates = [resource.introduction, ...resource.groupIntroductions].flatMap((entry) =>
    entry ? [entry.changedAt] : [],
  );
  return dates.sort((a, b) => b.localeCompare(a))[0] ?? null;
}

function buildRow(id: number, group: AccessGroupDto | null, resources: AccessResourceDto[]): AccessGroupRow {
  const introducedCount = resources.filter(isIntroduced).length;
  const introduction = group?.introduction ?? null;
  const row = { id, name: group?.name ?? '', introduction, resources, introducedCount };

  if (introduction?.isGranted && introduction.isRetrainingDue) {
    return { ...row, status: 'retraining', action: 'renew' };
  }
  if (resources.some((resource) => resource.isRetrainingDue)) {
    return { ...row, status: 'retraining', action: 'show' };
  }
  if (introduction?.isGranted) return { ...row, status: 'whole', action: 'menu' };

  let status: GroupStatus = 'some';
  if (introducedCount === 0) status = 'none';
  else if (introducedCount === resources.length) status = 'all';
  return { ...row, status, action: group ? 'grant' : 'show' };
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * One row per group, and one for the resources without a (visible) group. Rows with retraining due come first; within
 * those and the others by name, the ungrouped row after the groups.
 */
export function buildGroupRows(access: Pick<UserResourceAccessDto, 'groups' | 'resources'>): AccessGroupRow[] {
  const resources = [...access.resources].sort(byName);
  const rows = access.groups.map((group) =>
    buildRow(
      group.id,
      group,
      resources.filter((resource) => resource.groupIds.includes(group.id)),
    ),
  );
  const ungrouped = resources.filter((resource) => resource.groupIds.length === 0);
  if (ungrouped.length > 0) rows.push(buildRow(UNGROUPED_ID, null, ungrouped));

  const due = (row: AccessGroupRow) => Number(row.status === 'retraining');
  const ungroupedLast = (row: AccessGroupRow) => Number(row.id === UNGROUPED_ID);
  return rows.sort((a, b) => due(b) - due(a) || ungroupedLast(a) - ungroupedLast(b) || byName(a, b));
}

/** "All resources" has no filter of its own: it counts as "Some resources", as the group is not introduced whole. */
export function matchesStatus(row: AccessGroupRow, filter: StatusFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'some') return row.status === 'some' || row.status === 'all';
  return row.status === filter;
}

export function countIntroduced(resources: AccessResourceDto[]): number {
  return resources.filter(isIntroduced).length;
}

/** Resources whose name, or the name of one of their groups, contains the text. */
export function searchResources(
  access: Pick<UserResourceAccessDto, 'groups' | 'resources'>,
  query: string,
  ungroupedName: string,
): AccessResourceDto[] {
  const needle = query.trim().toLocaleLowerCase();
  const groupNames = new Map(access.groups.map((group) => [group.id, group.name]));
  return [...access.resources].sort(byName).filter((resource) => {
    const names = resource.groupIds.length ? resource.groupIds.map((id) => groupNames.get(id) ?? '') : [ungroupedName];
    return [resource.name, ...names].some((name) => name.toLocaleLowerCase().includes(needle));
  });
}

export type AccessReason =
  | { kind: 'introducer' }
  | { kind: 'maintainer' }
  | { kind: 'direct'; since: string; isDue: boolean }
  /** `group` is null for a group the viewer may not see. */
  | { kind: 'group'; group: { id: number; name: string } | null; since: string; isDue: boolean }
  | { kind: 'revoked'; since: string }
  | { kind: 'none' };

export interface ResourceExplanation {
  reason: AccessReason;
  /** Retraining due: whether a session start is refused until it is renewed. */
  isRetrainingDue: boolean;
  isBlocked: boolean;
}

/**
 * Why the user may, or may not, use a resource. Introducer and maintainer come first as they need no introduction; a
 * direct introduction is preferred over a group's. With retraining due the due one is named, as it is what makes it due
 * (an introduction no rule applies to does not count); else a valid one is preferred over a due one.
 */
export function explainResource(resource: AccessResourceDto, groups: AccessGroupDto[]): ResourceExplanation {
  const state = { isRetrainingDue: resource.isRetrainingDue, isBlocked: resource.isBlocked };
  const groupOf = (id: number | null) => groups.find((group) => group.id === id) ?? null;
  const direct = resource.introduction;
  const granted = resource.groupIntroductions.filter((entry) => entry.isGranted);

  if (resource.isIntroducer) return { ...state, reason: { kind: 'introducer' } };
  if (resource.isMaintainer) return { ...state, reason: { kind: 'maintainer' } };

  const preferred = granted.find((entry) => entry.isRetrainingDue === resource.isRetrainingDue);
  if (direct?.isGranted && (direct.isRetrainingDue === resource.isRetrainingDue || !preferred)) {
    return { ...state, reason: { kind: 'direct', since: direct.changedAt, isDue: direct.isRetrainingDue } };
  }
  const group = preferred ?? granted[0];
  if (group) {
    const found = groupOf(group.groupId);
    return {
      ...state,
      reason: {
        kind: 'group',
        group: found && { id: found.id, name: found.name },
        since: group.changedAt,
        isDue: group.isRetrainingDue,
      },
    };
  }

  const since = revokedSince(resource);
  return { ...state, reason: since ? { kind: 'revoked', since } : { kind: 'none' } };
}

export interface IntroductionTargetRef {
  type: 'resource' | 'group';
  id: number;
  name: string;
}

/**
 * What "Renew" on a due resource grants again: the introduction that is due. A group's introduction stays the group's,
 * so the user does not collect single introductions. Null when only a group the viewer may not see is due: granting the
 * resource instead would leave the group due, and could lift its block for good.
 */
export function renewTarget(resource: AccessResourceDto, groups: AccessGroupDto[]): IntroductionTargetRef | null {
  if (resource.introduction?.isGranted && resource.introduction.isRetrainingDue) {
    return { type: 'resource', id: resource.id, name: resource.name };
  }

  const dueIds = resource.groupIntroductions
    .filter((entry) => entry.isGranted && entry.isRetrainingDue)
    .map((entry) => entry.groupId);
  const group = groups.find((candidate) => dueIds.includes(candidate.id));
  return group ? { type: 'group', id: group.id, name: group.name } : null;
}

/** The day shown next to an introduced resource: of the introduction to itself, else of the group's. */
export function introducedSince(resource: AccessResourceDto): string | null {
  if (resource.introduction?.isGranted) return resource.introduction.changedAt;
  return resource.groupIntroductions.find((entry) => entry.isGranted)?.changedAt ?? null;
}
