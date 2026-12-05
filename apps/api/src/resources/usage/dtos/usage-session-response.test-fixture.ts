import {
  ResourceFormAction,
  ResourceUsageAction,
  type UsageSession,
  type UserContact,
} from '@attraccess/application-models';

/** The only keys a user embedded in a usage-session response may have (ATT-1449). */
export const USER_SUMMARY_KEYS = ['firstName', 'id', 'lastName', 'username'];

/** A user with every private account field set, so a leak of any of them shows. */
export function privateUser(id: number): UserContact {
  return {
    id,
    username: `user-${id}`,
    firstName: `First ${id}`,
    lastName: `Last ${id}`,
    email: `user-${id}@example.test`,
    locale: 'de',
    dateTimeLocale: 'de-DE',
    isEmailVerified: true,
    isDisabled: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    deletedAt: null,
    externalIdentifier: `ext-${id}`,
    creditBalance: 4242,
    billingFactor: 37,
  };
}

/**
 * A running session of user 2 with every relation that embeds a user: the user, the supervisor (3), the project
 * owner (4), a form submitter (5), and the bill.
 */
export function sessionWithPrivateUsers(overrides: Partial<UsageSession> = {}): UsageSession {
  return {
    id: 10,
    usageAction: ResourceUsageAction.Usage,
    resourceId: 1,
    userId: 2,
    startTime: new Date('2026-09-28T10:00:00Z'),
    startNotes: null,
    endTime: null,
    endNotes: null,
    usageInMinutes: -1,
    projectId: 9,
    previousUsageId: null,
    projectSwitchCharging: null,
    sessionStartTime: null,
    isFinalized: true,
    lifecyclePending: false,
    supervisorUserId: 3,
    sessionDurationCreditsPerMinute: 5,
    operatingDurationCreditsPerMinute: null,
    creditsPerUsage: 10,
    billingFactor: 80,
    meterRates: [{ meterId: 1, name: 'Energy', creditsPerUnit: 4 }],
    attributedOperatingDurationInMinutes: null,
    autoEndAt: null,
    maxAutoEndAt: null,
    estimatedDurationMinutes: null,
    autoEndWarnedOffsetMinutes: null,
    user: privateUser(2),
    supervisorUser: privateUser(3),
    project: {
      id: 9,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      archivedAt: null,
      name: 'Thesis',
      description: null,
      logo: null,
      owner: privateUser(4),
    },
    formSubmissions: [
      {
        id: 1,
        formId: 11,
        data: {},
        createdAt: new Date('2026-09-28T10:00:00Z'),
        updatedAt: new Date('2026-09-28T10:00:00Z'),
        userId: 5,
        resourceUsageId: 10,
        action: ResourceFormAction.START,
        user: privateUser(5),
      },
    ],
    billingTransaction: {
      id: 1,
      userId: 2,
      amount: 0,
      resourceUsageId: 10,
    } as UsageSession['billingTransaction'],
    ...overrides,
  };
}

/** Every object in the JSON that carries a `username`, with its path. */
function embeddedUsers(json: unknown, path = '$'): { path: string; keys: string[] }[] {
  if (Array.isArray(json)) return json.flatMap((item, index) => embeddedUsers(item, `${path}[${index}]`));
  if (!json || typeof json !== 'object') return [];
  const own = 'username' in json ? [{ path, keys: Object.keys(json).sort() }] : [];
  return [...own, ...Object.entries(json).flatMap(([key, value]) => embeddedUsers(value, `${path}.${key}`))];
}

/**
 * Allow-list check of a response: every embedded user is exactly the summary, so a new private field fails too.
 * Returns the paths of the users found, for asserting which relations were checked.
 */
export function expectOnlyUserSummaries(response: unknown): string[] {
  const json = JSON.parse(JSON.stringify(response));
  const users = embeddedUsers(json);
  // The path in both sides names the relation that failed.
  for (const user of users) expect(user).toEqual({ path: user.path, keys: USER_SUMMARY_KEYS });
  expect(JSON.stringify(json)).not.toContain('@example.test');
  return users.map((user) => user.path);
}
