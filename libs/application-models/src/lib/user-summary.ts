/**
 * A user as everyone may see them next to something they did (a message, a session, a maintenance, a project): the
 * name to show, nothing else (ATT-1449). E-mail, balance, billing factor, external ID and account state come only
 * from the endpoints made for them.
 */
export interface UserSummary {
  id: number;
  username: string;
  firstName: string | null;
  lastName: string | null;
  /** Whether the account was deleted; the name is then kept for display only. */
  isDeleted?: boolean;
}

/** Any user record a summary can be made of. */
export interface UserSummarySource {
  id: number;
  username: string;
  firstName: string | null;
  lastName: string | null;
  deletedAt?: Date | null;
  isDeleted?: boolean;
}

/** The summary of a user, field by field: no other account field is ever copied. */
export function toUserSummary(user: UserSummarySource): UserSummary {
  return {
    id: user.id,
    username: user.username,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    isDeleted: user.isDeleted ?? !!user.deletedAt,
  };
}

/** Keeps a relation's absence (not read) and null (no row) apart, so the JSON keeps its shape. */
export function toUserSummaryRelation(user: UserSummarySource | null | undefined): UserSummary | null | undefined {
  if (user === undefined) return undefined;
  return user && toUserSummary(user);
}
