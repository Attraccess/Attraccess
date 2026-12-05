import type { UserContact, UserRecord } from '@attraccess/application-models';

/** The only keys a user embedded in a response may have (ATT-1449): the shared user summary. */
export const USER_SUMMARY_KEYS = ['firstName', 'id', 'isDeleted', 'lastName', 'username'];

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

/** A stored account with its secrets and lock state set too, as a principal or a full read carries it. */
export function privateUserRecord(id: number): UserRecord {
  return {
    ...privateUser(id),
    emailVerificationToken: `verify-${id}`,
    emailVerificationTokenExpiresAt: new Date('2027-01-01T00:00:00Z'),
    passwordResetToken: `reset-${id}`,
    passwordResetTokenExpiresAt: new Date('2027-01-01T00:00:00Z'),
    lastUsernameChangeAt: null,
    lockedUntil: new Date('2027-01-01T00:00:00Z'),
    failedLoginAttempts: 3,
    firstFailedLoginAt: new Date('2026-01-03T00:00:00Z'),
    deleteAccountToken: `delete-${id}`,
    deleteAccountTokenExpiresAt: null,
    deleteAccountRequestedAt: null,
    nfcKeySeedToken: `seed-${id}`,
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
