import type { AuthenticationMethod } from './auth.types';
/**
 * Declarative audit policy a plugin contributes through `PluginBackendModule.auditDomains`.
 * The host registers the declaration, then enforces it on every event the plugin records:
 * only declared actions, subject types and detail fields are accepted, so a plugin can
 * never write arbitrary JSON into the audit log. The host additionally applies generic
 * bounds (identifier shapes, detail size) and rejects events whose pluginId does not own
 * the domain.
 */

/** Domain identifiers are lowercase snake_case and prefix every action and subject type. */
export const PLUGIN_AUDIT_DOMAIN_PATTERN = /^[a-z][a-z_]{0,31}$/;

/** One dot-separated segment of an action or subject type name. */
export const PLUGIN_AUDIT_SEGMENT_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;

/** Detail field name: camelCase segments, optionally dot-prefixed (e.g. `before.count`). */
export const PLUGIN_AUDIT_FIELD_PATTERN = /^[a-z][a-zA-Z0-9]*(?:\.[a-z][a-zA-Z0-9]*)*$/;

export const PLUGIN_AUDIT_LIMITS = {
  domainsPerPlugin: 4,
  actionsPerDomain: 64,
  subjectTypesPerAction: 8,
  fieldsPerAction: 32,
  oneOfEntries: 64,
  patternLength: 512,
  maxLengthCeiling: 4096,
  labelLocales: 8,
  labelLength: 120,
  actionLength: 128,
} as const;

export interface PluginAuditFieldPolicy {
  readonly type: 'string' | 'number' | 'boolean';
  /** Full-match regex source; the host anchors it. Strings only. */
  readonly pattern?: string;
  /** Closed value set; entries must match `type`. */
  readonly oneOf?: readonly (string | number)[];
  /** Inclusive numeric bounds. Numbers only. */
  readonly min?: number;
  readonly max?: number;
  /** Reject non-integers. Numbers only. */
  readonly integer?: boolean;
  /** Inclusive UTF-16 code-unit bound. Strings only. */
  readonly maxLength?: number;
}

export interface PluginAuditActionPolicy {
  /** Full action name; must start with `${domain}.`. */
  readonly action: string;
  /** Subject types accepted for this action; each must start with `${domain}.`. */
  readonly subjectTypes: readonly string[];
  /** Allowed detail fields. Events carrying any other field are rejected. */
  readonly details?: Readonly<Record<string, PluginAuditFieldPolicy>>;
}

export interface PluginAuditDomainDeclaration {
  /** Lowercase identifier; becomes the audit domain and the action/subject-type prefix. */
  readonly domain: string;
  /** Optional human-readable domain labels keyed by locale (e.g. `{ en: 'Demo devices' }`). */
  readonly labels?: Readonly<Record<string, string>>;
  readonly actions: readonly PluginAuditActionPolicy[];
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function validateFieldChoices(path: string, policy: Record<string, unknown>, declared: string): void {
  if (policy.pattern !== undefined) {
    if (declared !== 'string') throw new Error(`${path}: pattern requires type 'string'`);
    if (typeof policy.pattern !== 'string' || policy.pattern.length > PLUGIN_AUDIT_LIMITS.patternLength)
      throw new Error(`${path}: pattern must be a string of at most ${PLUGIN_AUDIT_LIMITS.patternLength} characters`);
    try {
      new RegExp(policy.pattern);
    } catch {
      throw new Error(`${path}: pattern is not a valid regular expression`);
    }
  }
  if (policy.oneOf !== undefined) {
    const entries = policy.oneOf;
    if (
      !Array.isArray(entries) ||
      entries.length === 0 ||
      entries.length > PLUGIN_AUDIT_LIMITS.oneOfEntries ||
      entries.some((entry) => typeof entry !== declared)
    )
      throw new Error(`${path}: oneOf must be 1-${PLUGIN_AUDIT_LIMITS.oneOfEntries} values of type '${declared}'`);
  }
}

function validateFieldPolicy(path: string, policy: unknown): void {
  if (!isPlainRecord(policy)) throw new Error(`${path}: field policy must be a plain object`);
  const declared = policy.type;
  if (declared !== 'string' && declared !== 'number' && declared !== 'boolean')
    throw new Error(`${path}: field type must be 'string', 'number' or 'boolean'`);
  const keys = Object.keys(policy);
  for (const key of keys)
    if (!['type', 'pattern', 'oneOf', 'min', 'max', 'integer', 'maxLength'].includes(key))
      throw new Error(`${path}: unknown field policy property "${key}"`);
  validateFieldChoices(path, policy, declared);
  for (const bound of ['min', 'max'] as const)
    if (policy[bound] !== undefined) {
      if (declared !== 'number' || typeof policy[bound] !== 'number' || !Number.isFinite(policy[bound] as number))
        throw new Error(`${path}: ${bound} requires a finite number and type 'number'`);
    }
  if (policy.integer !== undefined) {
    if (declared !== 'number' || typeof policy.integer !== 'boolean')
      throw new Error(`${path}: integer requires a boolean and type 'number'`);
  }
  if (policy.maxLength !== undefined) {
    if (
      declared !== 'string' ||
      typeof policy.maxLength !== 'number' ||
      !Number.isSafeInteger(policy.maxLength) ||
      policy.maxLength < 1 ||
      policy.maxLength > PLUGIN_AUDIT_LIMITS.maxLengthCeiling
    )
      throw new Error(
        `${path}: maxLength requires an integer 1-${PLUGIN_AUDIT_LIMITS.maxLengthCeiling} and type 'string'`,
      );
  }
}
/** Implemented by the generic audit foundation, not by individual plugins. */
export const PLUGIN_AUDIT_HOST_PROVIDER = Symbol.for('attraccess.plugin.auditHostProvider');

/** The user (session or API token) an event is attributed to. */
export interface PluginAuditPrincipal {
  userId: number;
  authenticationMethod: AuthenticationMethod;
  apiTokenId?: number;
}

/**
 * An event no user started, such as a scheduled job or a reconciliation the plugin ran on its own. The audit log
 * shows "System" as the actor. Never attribute such an event to a user instead.
 *
 * Do not audit state changes the plugin merely observed (telemetry, a sensor value, a device going briefly quiet).
 * The exception is a physical actuation or a security-relevant fact the plugin observed on a device it manages: a lock
 * operated by key or keypad, a lock error or alarm, a door opened, another administrator added to the device, or a
 * period the plugin could not observe. Those belong in the audit log as the device's actuation history. Record them
 * with this system principal and name where they came from in a detail field (for example `origin`), never as an
 * Attraccess user who did not act.
 */
export interface PluginAuditSystemPrincipal {
  kind: 'system';
}

export const PLUGIN_AUDIT_SYSTEM_PRINCIPAL: PluginAuditSystemPrincipal = Object.freeze({ kind: 'system' });

/** Who an audit event is attributed to: a user, or the system. */
export type PluginAuditActor = PluginAuditPrincipal | PluginAuditSystemPrincipal;

export function isPluginAuditSystemPrincipal(
  actor: PluginAuditActor | null | undefined,
): actor is PluginAuditSystemPrincipal {
  return !!actor && (actor as Partial<PluginAuditSystemPrincipal>).kind === 'system';
}

export interface PluginAuditEvent {
  action: string;
  operationId: string;
  principal: PluginAuditActor;
  outcome: 'attempted' | 'succeeded' | 'failed';
  subject: { type: string; id: number };
  /** Callers must project domain data through an explicit allowlist. */
  details: Readonly<Record<string, string | number | boolean | null>>;
}

/** Only `recorded` means the host durably accepted the event. */
export type PluginAuditReceipt = { status: 'recorded' } | { status: 'unavailable' };

/** Most entries one `query` returns. */
export const PLUGIN_AUDIT_QUERY_MAX_LIMIT = 100;

/**
 * Reads the calling plugin's own audit entries. Every filter narrows the result; a filter naming another plugin's or
 * a core domain, action or subject type matches nothing. Entries older than the configured retention are never
 * returned.
 */
export interface PluginAuditQuery {
  /** One of the plugin's declared domains. Without it, all of them. */
  domain?: string;
  action?: string;
  /** Entries whose action starts with this prefix, e.g. `matter.lock_`. */
  actionPrefix?: string;
  outcome?: 'attempted' | 'succeeded' | 'failed';
  subject?: { type: string; id?: number };
  /** Inclusive time bounds. */
  from?: Date;
  to?: Date;
  /** The `nextCursor` of the previous page. */
  cursor?: string;
  /** 1 to {@link PLUGIN_AUDIT_QUERY_MAX_LIMIT}; 50 by default. */
  limit?: number;
}

/** One stored entry of the plugin, newest first in a page. */
export interface PluginAuditEntry {
  id: string;
  at: Date;
  domain: string;
  action: string;
  operationId: string;
  outcome: 'attempted' | 'succeeded' | 'failed';
  /** `system` for events no user started. */
  actor: { kind: 'user'; userId: number } | { kind: 'system' };
  subject: { type: string; id: number | null };
  details: Readonly<Record<string, string | number | boolean | null>>;
}

/** `unavailable`: the audit store cannot be read now; the plugin must not treat it as "no entries". */
export type PluginAuditPage =
  { status: 'ok'; items: PluginAuditEntry[]; nextCursor: string | null } | { status: 'unavailable' };

export interface PluginAuditContext {
  record(event: PluginAuditEvent): Promise<PluginAuditReceipt>;
  /** Reads the plugin's own entries. Absent on hosts predating the plugin audit read API (ATT-1004). */
  query?(query: PluginAuditQuery): Promise<PluginAuditPage>;
}

export interface PluginAuditHostProvider {
  record(event: PluginAuditEvent & { pluginId: string }): Promise<PluginAuditReceipt>;
  query?(query: PluginAuditQuery & { pluginId: string }): Promise<PluginAuditPage>;
}

const dottedName = (prefix: string, value: unknown, maxLength: number): boolean => {
  if (typeof value !== 'string' || value.length > maxLength || !value.startsWith(`${prefix}.`)) return false;
  const segments = value.slice(prefix.length + 1).split('.');
  return segments.length > 0 && segments.every((segment) => PLUGIN_AUDIT_SEGMENT_PATTERN.test(segment));
};

function validateDomainLabels(declaration: PluginAuditDomainDeclaration, prefix: string): void {
  if (declaration.labels !== undefined) {
    if (!isPlainRecord(declaration.labels)) throw new Error(`Audit domain "${prefix}": labels must be a plain object`);
    const locales = Object.keys(declaration.labels);
    if (locales.length > PLUGIN_AUDIT_LIMITS.labelLocales)
      throw new Error(`Audit domain "${prefix}": at most ${PLUGIN_AUDIT_LIMITS.labelLocales} label locales`);
    for (const locale of locales) {
      const label = declaration.labels[locale];
      if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(locale))
        throw new Error(`Audit domain "${prefix}": invalid label locale "${locale}"`);
      if (typeof label !== 'string' || label.trim().length === 0 || label.length > PLUGIN_AUDIT_LIMITS.labelLength)
        throw new Error(
          `Audit domain "${prefix}": label for "${locale}" must be 1-${PLUGIN_AUDIT_LIMITS.labelLength} characters`,
        );
    }
  }
}

/**
 * Validates one plugin-contributed audit domain declaration and returns it unchanged.
 * Throws a descriptive error on any violation; hosts quarantine the plugin in that case.
 * Cross-domain concerns (collisions with core or other plugins) are checked by the host registry.
 */
export function validatePluginAuditDomainDeclaration<T extends PluginAuditDomainDeclaration>(declaration: T): T {
  if (!isPlainRecord(declaration)) throw new Error('Audit domain declaration must be a plain object');
  const where = typeof declaration.domain === 'string' ? declaration.domain : '(unknown)';
  if (typeof declaration.domain !== 'string' || !PLUGIN_AUDIT_DOMAIN_PATTERN.test(declaration.domain))
    throw new Error(`Audit domain "${where}": domain must match ${PLUGIN_AUDIT_DOMAIN_PATTERN.source}`);
  const prefix = declaration.domain;
  validateDomainLabels(declaration, prefix);
  if (!Array.isArray(declaration.actions) || declaration.actions.length === 0)
    throw new Error(`Audit domain "${prefix}": actions must be a non-empty array`);
  if (declaration.actions.length > PLUGIN_AUDIT_LIMITS.actionsPerDomain)
    throw new Error(`Audit domain "${prefix}": at most ${PLUGIN_AUDIT_LIMITS.actionsPerDomain} actions`);
  const seenActions = new Set<string>();
  for (const entry of declaration.actions) {
    if (!isPlainRecord(entry)) throw new Error(`Audit domain "${prefix}": action policy must be a plain object`);
    const action = entry.action;
    if (typeof action !== 'string' || !dottedName(prefix, action, PLUGIN_AUDIT_LIMITS.actionLength))
      throw new Error(`Audit domain "${prefix}": action must be a "${prefix}."-prefixed dotted lowercase name`);
    if (seenActions.has(action)) throw new Error(`Audit domain "${prefix}": duplicate action "${action}"`);
    seenActions.add(action);
    const entryKeys = Object.keys(entry);
    for (const key of entryKeys)
      if (!['action', 'subjectTypes', 'details'].includes(key))
        throw new Error(`Audit domain "${prefix}", action "${action}": unknown property "${key}"`);
    if (!Array.isArray(entry.subjectTypes) || entry.subjectTypes.length === 0)
      throw new Error(`Audit domain "${prefix}", action "${action}": subjectTypes must be a non-empty array`);
    if (entry.subjectTypes.length > PLUGIN_AUDIT_LIMITS.subjectTypesPerAction)
      throw new Error(
        `Audit domain "${prefix}", action "${action}": at most ${PLUGIN_AUDIT_LIMITS.subjectTypesPerAction} subject types`,
      );
    const seenSubjects = new Set<string>();
    for (const subjectType of entry.subjectTypes) {
      if (!dottedName(prefix, subjectType, PLUGIN_AUDIT_LIMITS.actionLength))
        throw new Error(
          `Audit domain "${prefix}", action "${action}": subject type must be a "${prefix}."-prefixed dotted lowercase name`,
        );
      if (seenSubjects.has(subjectType))
        throw new Error(`Audit domain "${prefix}", action "${action}": duplicate subject type "${subjectType}"`);
      seenSubjects.add(subjectType);
    }
    if (entry.details !== undefined) {
      if (!isPlainRecord(entry.details))
        throw new Error(`Audit domain "${prefix}", action "${action}": details must be a plain object`);
      const fields = Object.keys(entry.details);
      if (fields.length > PLUGIN_AUDIT_LIMITS.fieldsPerAction)
        throw new Error(
          `Audit domain "${prefix}", action "${action}": at most ${PLUGIN_AUDIT_LIMITS.fieldsPerAction} detail fields`,
        );
      for (const field of fields) {
        if (!PLUGIN_AUDIT_FIELD_PATTERN.test(field))
          throw new Error(
            `Audit domain "${prefix}", action "${action}": detail field "${field}" must match ${PLUGIN_AUDIT_FIELD_PATTERN.source}`,
          );
        validateFieldPolicy(`Audit domain "${prefix}", action "${action}", field "${field}"`, entry.details[field]);
      }
    }
  }
  return declaration;
}
