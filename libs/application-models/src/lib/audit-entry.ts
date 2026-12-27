import type { ListSort } from './list-sort';

export type AuditOutcome = 'attempted' | 'succeeded' | 'failed';

/** How a principal authenticated. Extend this list (not a copy of it) when a new method is added. */
export const AUTHENTICATION_METHODS = ['session', 'api-token', 'mcp-oauth'] as const;
export type AuthenticationMethod = (typeof AUTHENTICATION_METHODS)[number];

export type AuditAuthenticationMethod = AuthenticationMethod;

type AuditEntryDetails = Record<string, string | number | boolean | null>;

/** One audit record before storage: everything but the identity and timestamp the store assigns. */
export interface AuditEntryDraft {
  domain: string;
  pluginId: string | null;
  action: string;
  operationId: string;
  actorId: number | null;
  authenticationMethod: AuditAuthenticationMethod | null;
  apiTokenId: number | null;
  outcome: AuditOutcome;
  subjectType: string;
  subjectId: number | null;
  ipAddress: string | null;
  userAgent: string | null;
  details: AuditEntryDetails;
}

/** A stored audit record. */
export interface AuditEntry extends AuditEntryDraft {
  id: number;
  at: Date;
}

/**
 * The audit log sorts by time only: it is paged by a row cursor, which follows the id, and ids follow time.
 * Without a sort it lists the newest first.
 */
export const AUDIT_SORT_FIELDS = ['at'] as const;
export type AuditSortField = (typeof AUDIT_SORT_FIELDS)[number];

/** Filters of the audit listing. `notBefore` is the retention cutoff; every filter narrows the result. */
export interface AuditEntryFilter extends ListSort<AuditSortField> {
  notBefore: Date;
  /** Only entries a plugin recorded: the plugin audit read API is scoped by it. */
  pluginId?: string;
  /** Only entries recorded under one of these plugin ids (a plugin's current id and its older ids). */
  pluginIds?: readonly string[];
  domain?: string;
  action?: string;
  outcome?: AuditOutcome;
  operationId?: string;
  actorId?: number;
  subjectId?: number;
  subjectType?: string;
  /** Entries whose action starts with this prefix. */
  eventPrefix?: string;
  from?: Date;
  to?: Date;
  /** Cursor, the last entry of the previous page: only entries after it in the listing's order (newest first: smaller ids). */
  beforeId?: number;
}

/** Kinds of subjects whose current display name the audit listing can look up. */
/** `user` resolves to the display name, `username` to the plain username. */
export type AuditSubjectNameKind = 'user' | 'username' | 'resource' | 'resource-group' | 'project' | 'role';
