import type { AuditEntry, AuditSubjectNameKind } from '@attraccess/application-models';
import type { AuditEntryReader } from '../audit-persistence.port';
import { AuditEntryDto } from '../dto/audit-response.dto';

const name = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value : undefined;

/** Where entries of the administration keep the name of their subject. */
const ADMINISTRATION_NAMES: ReadonlyMap<string, string> = new Map([
  ['mqtt-server', 'serverName'],
  ['custom-device', 'deviceName'],
  ['device', 'deviceName'],
]);

function recordedSubjectLabel(entry: AuditEntry): string | undefined {
  const details = entry.details;
  if (name(details.subjectLabel)) return name(details.subjectLabel);
  const nameKey = entry.domain === 'administration' ? ADMINISTRATION_NAMES.get(entry.subjectType) : undefined;
  if (nameKey) return name(details[nameKey]);
  // A plugin whose name was never recorded (data of an unknown plugin) is named by its plugin id, not the subject hash.
  if (entry.domain === 'administration' && entry.subjectType === 'plugin-package')
    return name(details.pluginName) ?? name(details.packageName) ?? name(details.pluginId);
  if (entry.domain === 'sso' && entry.subjectType === 'sso.provider') {
    for (const value of [details.after, details.before]) {
      if (typeof value !== 'string') continue;
      try {
        const provider = JSON.parse(value);
        if (provider?.id === entry.subjectId && name(provider.name)) return name(provider.name);
      } catch {
        /* Historical malformed snapshots retain their original details. */
      }
    }
  }
  // A maintenance schedule's name belongs to the schedule, not its resource subject.
  const isResource =
    entry.domain === 'resource' && entry.subjectType === 'resource' && entry.action.startsWith('resource.');
  const isGroup = entry.domain === 'resource' && entry.subjectType === 'resource_group';
  if (entry.domain === 'resource' && entry.subjectType === 'flow')
    return name(details.flowName) ?? name(details['after.name']) ?? name(details['before.name']);
  const isProject = entry.domain === 'project' && entry.subjectType === 'project';
  if (isResource || isGroup || isProject)
    return name(details['after.name']) ?? name(details['before.name']) ?? name(details.name);
  return undefined;
}

async function currentNames(
  reader: AuditEntryReader,
  kind: AuditSubjectNameKind,
  ids: Array<number | null>,
): Promise<Map<number, string>> {
  const uniqueIds = [...new Set(ids.filter((id): id is number => Number.isSafeInteger(id) && Number(id) > 0))];
  if (!uniqueIds.length) return new Map();
  try {
    const names = await reader.findCurrentNames(kind, uniqueIds);
    return new Map([...names].filter(([, label]) => name(label)));
  } catch {
    // Readable history must remain available when optional current-name lookup fails.
    return new Map();
  }
}

/** Adds explicitly labelled read-time names without mutating immutable historical rows. */
export async function auditEntriesWithLabels(
  reader: AuditEntryReader,
  entries: AuditEntry[],
): Promise<AuditEntryDto[]> {
  const subjects = (domain: string, type: string) =>
    entries
      .filter((entry) => entry.domain === domain && entry.subjectType === type && !recordedSubjectLabel(entry))
      .map((entry) => entry.subjectId);
  const [users, usernames, resources, groups, projects, roles] = await Promise.all([
    currentNames(reader, 'user', [
      ...entries.map((entry) => entry.actorId),
      ...subjects('identity', 'identity.user'),
      ...subjects('sso', 'user'),
    ]),
    currentNames(
      reader,
      'username',
      entries.filter((entry) => !name(entry.details.actorUsername)).map((entry) => entry.actorId),
    ),
    currentNames(reader, 'resource', subjects('resource', 'resource')),
    currentNames(reader, 'resource-group', subjects('resource', 'resource_group')),
    currentNames(reader, 'project', subjects('project', 'project')),
    currentNames(reader, 'role', subjects('identity', 'identity.role')),
  ]);
  return entries.map((entry) => {
    const recordedActor = name(entry.details.actorUsername);
    const actorUsername = recordedActor ?? usernames.get(entry.actorId);
    // The account's current display name; a deleted account only has the username that was recorded.
    const actorDisplayName = users.get(entry.actorId) ?? actorUsername;
    const isRole = entry.domain === 'identity' && entry.subjectType === 'identity.role';
    const subjectNames =
      entry.domain === 'resource' && entry.subjectType === 'resource'
        ? resources
        : entry.domain === 'resource' && entry.subjectType === 'resource_group'
          ? groups
          : entry.domain === 'project' && entry.subjectType === 'project'
            ? projects
            : (entry.domain === 'identity' && entry.subjectType === 'identity.user') ||
                (entry.domain === 'sso' && entry.subjectType === 'user')
              ? users
              : isRole
                ? roles
                : undefined;
    const currentSubject = subjectNames?.get(entry.subjectId);
    // Entries of a role record only its key, which stands in once the role is deleted.
    const recordedRoleKey = isRole && !currentSubject ? name(entry.details.role) : undefined;
    const recordedSubject = recordedSubjectLabel(entry) ?? recordedRoleKey;
    const subjectLabel = recordedSubject ?? currentSubject;
    return {
      ...entry,
      ...(actorDisplayName ? { actorDisplayName } : {}),
      ...(actorUsername
        ? { actorUsername, actorUsernameSource: recordedActor ? ('recorded' as const) : ('current' as const) }
        : {}),
      ...(subjectLabel
        ? { subjectLabel, subjectLabelSource: recordedSubject ? ('recorded' as const) : ('current' as const) }
        : {}),
    };
  });
}
