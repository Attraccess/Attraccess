import { isIP } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { AuditDetails, AuditEvent, AuditOrigin } from '../recorder/audit-event';
import { dataFields, positive, uuid, oneOf, isAuthenticationMethod, printable } from './projection';
import type { AuthenticationMethod } from '@attraccess/application-models';

export const identityPolicies = {
  login: ['reason'],
  logout: [],
  registration: ['reason'],
  password_reset_requested: ['reason'],
  verification_email_resent: ['reason'],
  unverified_email_changed: ['reason'],
  password_reset_completed: ['reason'],
  sso_account_link: ['reason'],
  two_factor_setup_started: [],
  two_factor_enabled: [],
  two_factor_disabled: [],
  two_factor_policy_updated: ['before', 'after'],
  two_factor_admin_reset: ['method', 'recoveryReason', 'approverId', 'readerId', 'cardId', 'refusal'],
  two_factor_admin_reset_requested: ['method', 'recoveryReason', 'readerId', 'cardId', 'refusal'],
  two_factor_admin_reset_approved: ['note', 'refusal'],
  two_factor_admin_reset_rejected: ['note', 'refusal'],
  two_factor_recovery_completed: [],
  two_factor_recovery_codes_generated: [],
  two_factor_recovery_code_used: [],
  // Someone signed in could not prove who they are again before a change of their own account.
  identity_check: ['method', 'reason', 'providerId'],
  passkey_created: [],
  passkey_renamed: [],
  passkey_deleted: [],
  sso_login: ['providerId', 'reason'],
  user_created: [],
  user_updated: ['field'],
  user_deleted: [],
  user_disabled: [],
  user_enabled: [],
  user_unlocked: [],
  user_sso_disconnected: ['providerId', 'roleHandling', 'administratorKept'],
  user_role_assigned: ['role'],
  user_role_removed: ['role'],
  role_created: ['role'],
  role_updated: ['role'],
  role_deleted: ['role'],
  password_policy_updated: ['before', 'after', 'field'],
  password_policy_override_updated: ['role', 'before', 'after', 'field'],
  password_policy_override_deleted: ['role', 'before'],
} as const satisfies Record<string, readonly string[]>;

export const identityFields: Record<string, (value: unknown) => boolean> = {
  reason: oneOf(
    'invalid_credentials',
    'account_locked',
    'rate_limited',
    'two_factor_required',
    'two_factor_invalid',
    'email_not_verified',
    'account_disabled',
    'invalid_token',
    'invalid_input',
    'unknown_user',
    'dependency_failure',
    'sso_mismatch',
    'sso_failed',
  ),
  providerId: positive,
  roleHandling: oneOf('convert', 'delete'),
  administratorKept: oneOf('yes'),
  method: oneOf('in_person', 'card_tap', 'server_cli', 'password', 'passkey', 'sso'),
  // Free text of the administrator, fitted to the details limit by the caller (`fitAuditText`).
  recoveryReason: (value) => printable(value, 600),
  note: (value) => printable(value, 600),
  approverId: positive,
  readerId: positive,
  cardId: positive,
  refusal: oneOf(
    'self',
    'sso_user',
    'two_factor_not_enabled',
    'user_disabled',
    'after_password_reset',
    'in_person_only',
    'user_not_found',
    'approval_missing',
    'identity_check_missing',
    'approver_not_eligible',
    'request_not_open',
    'no_approver',
  ),
  // RbacService truncates normalized names after joining parts, which can leave a trailing hyphen.
  role: (value) => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value),
  field: oneOf(
    'username',
    'name',
    'email',
    'password',
    'billingFactor',
    'isEmailVerified',
    'isActive',
    'role',
    'minLength',
    'maxLength',
    'allowAllUnicode',
    'requireLowercase',
    'requireUppercase',
    'requireDigit',
    'requireNumber',
    'requireSpecial',
    'checkHIBP',
    'checkCommonPasswords',
    'minZxcvbnScore',
    'historySize',
    'rotationDays',
    'zxcvbnMinScore',
    'historyCount',
  ),
  before: policySnapshot,
  after: policySnapshot,
};

export function policySnapshot(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const snapshot = JSON.parse(value);
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return false;
    return Object.entries(snapshot).every(([key, entry]) => policySnapshotFields[key]?.(entry) === true);
  } catch {
    return false;
  }
}

export const nullable = (validate: (value: unknown) => boolean) => (value: unknown) =>
  value === null || validate(value);

export const integerBetween = (minimum: number, maximum: number) => (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

export const policySnapshotFields: Record<string, (value: unknown) => boolean> = {
  role: (value) => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value),
  minLength: nullable(integerBetween(8, 1024)),
  maxLength: nullable(integerBetween(8, 1024)),
  allowAllUnicode: nullable((value) => typeof value === 'boolean'),
  requireUppercase: nullable((value) => typeof value === 'boolean'),
  requireLowercase: nullable((value) => typeof value === 'boolean'),
  requireDigit: nullable((value) => typeof value === 'boolean'),
  requireSpecial: nullable((value) => typeof value === 'boolean'),
  checkHIBP: nullable((value) => typeof value === 'boolean'),
  checkCommonPasswords: nullable((value) => typeof value === 'boolean'),
  minZxcvbnScore: nullable(integerBetween(0, 4)),
  twoFactorPolicy: oneOf('optional', 'required_for_privileged', 'required_for_all'),
  historySize: nullable(integerBetween(0, 50)),
  // Retired rule; events recorded before its removal carry it.
  rotationDays: nullable(integerBetween(0, 3650)),
};

export type IdentityAuditAction = keyof typeof identityPolicies;

/** Projection input of an identity-domain event: the action without its `identity.` prefix. */
export interface IdentityAuditInput {
  action: IdentityAuditAction;
  operationId: string;
  outcome: 'attempted' | 'succeeded' | 'failed';
  actorId?: number;
  authenticationMethod?: AuthenticationMethod;
  apiTokenId?: number;
  subjectType?: 'identity.user' | 'identity.role' | 'identity.password_policy' | 'identity.two_factor_policy';
  subjectId?: number;
  details: Record<string, unknown>;
  request?: { ipAddress?: string; userAgent?: string };
}

export interface ProjectedIdentityAuditEvent {
  action: `identity.${IdentityAuditAction}`;
  operationId: string;
  outcome: IdentityAuditInput['outcome'];
  actorId: number | null;
  authenticationMethod: AuthenticationMethod | null;
  apiTokenId: number | null;
  subjectType: NonNullable<IdentityAuditInput['subjectType']>;
  subjectId: number | null;
  details: Record<string, string | number | boolean | null>;
  ipAddress: string | null;
  userAgent: string | null;
}
export const ipAddress = (value: unknown) => typeof value === 'string' && value.length <= 45 && isIP(value) !== 0;
export const userAgent = (value: unknown) => typeof value === 'string' && value.length <= 512 && !/[\r\n]/.test(value);
export function identityRequestMetadata(value: unknown): Pick<ProjectedIdentityAuditEvent, 'ipAddress' | 'userAgent'> {
  const request = value === undefined ? Object.create(null) : dataFields(value, ['ipAddress', 'userAgent']);
  // Request metadata is client-controlled and optional; a bad header must not suppress the audit event.
  const ip =
    request && typeof request.ipAddress === 'string' && ipAddress(request.ipAddress) ? request.ipAddress : null;
  const agent =
    request && typeof request.userAgent === 'string' ? request.userAgent.replace(/[\r\n]/g, '').slice(0, 512) : null;
  return { ipAddress: ip, userAgent: agent !== null && userAgent(agent) ? agent : null };
}
export function validIdentityPrincipal(event: Record<string, unknown>): boolean {
  if (event.actorId !== undefined && !positive(event.actorId)) return false;
  const authenticationMethod = event.authenticationMethod;
  const apiTokenId = event.apiTokenId;
  if (
    (authenticationMethod !== undefined && !isAuthenticationMethod(authenticationMethod)) ||
    (apiTokenId !== undefined && !positive(apiTokenId)) ||
    (authenticationMethod === 'api-token' && !positive(apiTokenId)) ||
    (authenticationMethod !== 'api-token' && apiTokenId !== undefined)
  )
    return false;
  return true;
}

/** Closed identity event schema. Request metadata is copied separately from event details. */
export function projectIdentityAuditEvent(input: unknown): ProjectedIdentityAuditEvent | null {
  try {
    const event = dataFields(input, [
      'action',
      'operationId',
      'outcome',
      'actorId',
      'authenticationMethod',
      'apiTokenId',
      'subjectType',
      'subjectId',
      'details',
      'request',
    ]);
    if (
      !event ||
      typeof event.action !== 'string' ||
      !Object.prototype.hasOwnProperty.call(identityPolicies, event.action)
    )
      return null;
    const action = event.action as IdentityAuditAction;
    if (!uuid(event.operationId) || !['attempted', 'succeeded', 'failed'].includes(event.outcome as string))
      return null;
    if (!validIdentityPrincipal(event)) return null;
    const authenticationMethod = event.authenticationMethod;
    const apiTokenId = event.apiTokenId;
    if (
      event.subjectType !== undefined &&
      !['identity.user', 'identity.role', 'identity.password_policy', 'identity.two_factor_policy'].includes(
        event.subjectType as string,
      )
    )
      return null;
    if (event.subjectId !== undefined && !positive(event.subjectId)) return null;
    const source = dataFields(event.details, identityPolicies[action]);
    if (!source) return null;
    const details: Record<string, string | number | boolean | null> = Object.create(null);
    for (const [key, value] of Object.entries(source)) {
      if (!identityFields[key](value)) return null;
      details[key] = value as string | number | boolean | null;
    }
    if (Buffer.byteLength(JSON.stringify(details), 'utf8') > 4096) return null;
    return {
      action: `identity.${action}`,
      operationId: event.operationId,
      outcome: event.outcome as IdentityAuditInput['outcome'],
      actorId: (event.actorId as number | undefined) ?? null,
      authenticationMethod: (authenticationMethod as AuthenticationMethod | undefined) ?? null,
      apiTokenId: (apiTokenId as number | undefined) ?? null,
      subjectType: (event.subjectType as IdentityAuditInput['subjectType'] | undefined) ?? 'identity.user',
      subjectId: (event.subjectId as number | undefined) ?? null,
      details,
      ...identityRequestMetadata(event.request),
    };
  } catch {
    return null;
  }
}

export const IDENTITY_AUDIT_ACTIONS = Object.keys(identityPolicies).map((action) => `identity.${action}`);

/** An identity envelope for a change `origin` made to `subject` (default: the identity.user with that id). */
export function identityAuditEvent(
  action: IdentityAuditAction,
  origin: AuditOrigin,
  subject: { type?: NonNullable<IdentityAuditInput['subjectType']>; id: number | null },
  details: AuditDetails = {},
  outcome: IdentityAuditInput['outcome'] = 'succeeded',
): AuditEvent<'identity'> {
  return {
    domain: 'identity',
    action: `identity.${action}`,
    operationId: randomUUID(),
    outcome,
    actor: origin.actor,
    subject: { type: subject.type ?? 'identity.user', id: subject.id },
    details,
    ...(origin.request ? { request: origin.request } : {}),
  };
}
