import type { UserAccessSnapshot } from '@attraccess/application-models';

export const USER_ACCESS_STORE = Symbol.for('attraccess.resources.user-access-store');

/** What one user may use, read as a whole so that no query is needed per resource or introduction. */
export interface UserAccessStore {
  load(userId: number): Promise<UserAccessSnapshot>;
}
