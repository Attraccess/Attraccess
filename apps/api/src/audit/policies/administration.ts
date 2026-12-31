import { createHash } from 'crypto';
import { EmailTemplateType, NETWORK_RESTRICTION_HEADER_NAME_PATTERN } from '@attraccess/application-models';
import { valid, validRange } from 'semver';
import type { AuthenticationMethod } from '@attraccess/application-models';
import { DEVICE_PIN_SYSTEM_ACTIONS, type DevicePinAuditAction, devicePinRules } from './device-pin';
import { AUDIT_DOMAIN_NAME, isAuthenticationMethod } from './projection';
import { PLUGIN_FAILURE_PHASES } from '../../plugin-system/runtime/boot-guard';

/** URLs may carry credentials, query tokens or private paths: record the origin only. */
export function safeAuditOrigin(value: string): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.origin : 'custom-source';
  } catch {
    return 'custom-source';
  }
}

export function safeRequestedSpec(value: string): string {
  if (value === 'custom-source') return value;
  if (typeof value !== 'string' || value.length > 100) return 'custom-source';
  return validRange(value) || /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(value) ? value : 'custom-source';
}

export function safeAuditHost(value: string): string {
  if (!value || value === 'configured') return value;
  return /^[a-zA-Z0-9_.:[\]-]{1,253}$/.test(value) ? value : 'configured';
}

export function safeAuditSender(value: string): string {
  const address = value.match(/(?:<|^)([^<>\s]+@[^<>\s]+)(?:>|$)/)?.[1];
  return address && /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9.-]+$/.test(address)
    ? address
    : value
      ? 'configured'
      : '';
}

/** Projection input of an administration-domain event. */
export interface AdministrationAuditInput {
  action: string;
  operationId?: string;
  /** Null only for the system actor, on the actions the host performs on its own. */
  actorId: number | null;
  authenticationMethod?: AuthenticationMethod;
  apiTokenId?: number;
  subjectType: string;
  subjectId: number;
  outcome?: 'succeeded' | 'failed';
  details: Record<string, string | number>;
}

export type Check = (value: unknown) => boolean;

export type PreviousAuditSettings = { enabled: boolean; domains: readonly string[] };

export const text: Check = (v) =>
  typeof v === 'string' && v.length <= 256 && Array.from(v).every((character) => character.charCodeAt(0) >= 32);

/**
 * A plugin manifest's name and version as `pluginName`/`pluginVersion` details, which label the audit target.
 * Blank values are left out, as is anything `text` rejects (over 256 characters, characters below U+0020, not a
 * string), so an odd manifest never makes the whole event drop.
 */
export function auditPluginIdentity(manifest: { name?: unknown; version?: unknown } | undefined) {
  const usable = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && text(value);
  return {
    ...(usable(manifest?.name) ? { pluginName: manifest.name } : {}),
    ...(usable(manifest?.version) ? { pluginVersion: manifest.version } : {}),
  };
}

export const flag: Check = (v) => v === 0 || v === 1;

export const enumeration =
  (...values: string[]): Check =>
  (v) =>
    typeof v === 'string' && values.includes(v);

export const identifier: Check = (v) => typeof v === 'string' && /^[a-zA-Z0-9_.@/-]{1,214}$/.test(v);

export const exactVersion: Check = (v) => typeof v === 'string' && v.length <= 100 && !!valid(v);

export const spec: Check = (v) => typeof v === 'string' && v === safeRequestedSpec(v);

export const origin: Check = (v) => typeof v === 'string' && v === safeAuditOrigin(v);

export const count: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 0;

export const positive: Check = (v) => count(v) && (v as number) > 0;

export const permissions: Check = (v) => {
  if (typeof v !== 'string' || v.length > 4096) return false;
  try {
    const values = JSON.parse(v);
    return (
      Array.isArray(values) &&
      values.length <= 100 &&
      values.every((value) => typeof value === 'string' && /^[a-zA-Z0-9_.*:-]{1,120}$/.test(value))
    );
  } catch {
    return false;
  }
};

export const locale: Check = (v) => typeof v === 'string' && /^[a-z]{2,3}(-[A-Z]{2,3})?$/.test(v);

export const SETTING_KEYS = [
  'app.url',
  'app.publicInternetUrl',
  'app.defaultLanguage',
  'app.licenseKeyConfigured',
  'app.licenseKeyChanged',
  'smtp.service',
  'smtp.host',
  'smtp.port',
  'smtp.secure',
  'smtp.from',
  'smtp.userConfigured',
  'smtp.userChanged',
  'smtp.passConfigured',
  'smtp.passwordChanged',
  'server.frontendUrl',
  'server.trustedOrigins',
  'server.trustProxy',
  'server.sessionCookieMaxAgeMs',
  'server.maxFileSizeBytes',
  'server.imageCacheMaxAgeDays',
  'server.mcpOauthClients',
  'audit.enabled',
  'audit.domains',
  'audit.plugin_domains_disabled',
  'audit.retention_days',
  'audit.pin_photos_allowed',
  'audit.pin_photos_notice',
  'resources.activityVisibility',
  'resources.listVisibility',
  'attractap.cardWriterMode',
  'attractap.cardWriterReaders',
  'attractap.cardWriterReaderCount',
  'attractap.allowUidOnlyCards',
  'networkRestriction.enabled',
  'networkRestriction.allowedRanges',
  'networkRestriction.ipSource',
  'networkRestriction.headerName',
  'networkRestriction.roleActions',
  'metrics.apiKeyConfigured',
  'metrics.slowQueryThresholdSeconds',
  ...['http', 'ws', 'cron', 'db', 'external', 'sse', 'flow'].map((key) => `metrics.toggles.${key}`),
  ...['maxAttempts', 'windowSeconds', 'lockoutDurationSeconds', 'exponentialBackoff', 'backoffMultiplier'].map(
    (key) => `auth.rateLimit.${key}`,
  ),
  ...['sendMaxPerWindow', 'sendWindowSeconds', 'contactMaxPerWindow', 'contactWindowSeconds'].map(
    (key) => `messaging.rateLimit.${key}`,
  ),
];

export const settings = { settingKey: enumeration(...SETTING_KEYS), before: text, after: text };

const coreTemplateType = enumeration(...Object.values(EmailTemplateType));

/** A core template type or a plugin template key, `plugin.<plugin name>.<template id>`. */
export const templateType: Check = (v) =>
  coreTemplateType(v) ||
  (typeof v === 'string' && v.length <= 256 && /^plugin\.[a-zA-Z0-9_.@/-]+\.[a-z0-9][a-z0-9_-]*$/.test(v));

export const template = { templateType };

export const mqtt = {
  serverName: text,
  host: (v: unknown) => typeof v === 'string' && v === safeAuditHost(v),
  port: count,
  usernameConfigured: flag,
  passwordChanged: flag,
  useTls: flag,
  caCertConfigured: flag,
  tlsInsecure: flag,
  tlsServername: (v: unknown) => typeof v === 'string' && v === safeAuditHost(v),
  defaultPublishQos: count,
  defaultPublishRetain: flag,
  defaultSubscribeQos: count,
};

export const registry = { registryId: identifier, registryName: text, registryUrl: origin };

export const policy = {
  checksEnabled: flag,
  automaticUpdates: flag,
  updateMode: enumeration('off', 'patch', 'minor', 'follow'),
  // ISO weekdays, comma separated; empty while no day is chosen.
  maintenanceWeekdays: (v: unknown) => typeof v === 'string' && /^([1-7](,[1-7]){0,6})?$/.test(v),
  maintenanceTimeZone: text,
  maintenanceStartMinute: count,
  maintenanceDurationMinutes: count,
  prerelease: flag,
};

export const pkg = {
  packageName: identifier,
  oldVersion: exactVersion,
  newVersion: exactVersion,
  requestedSpec: spec,
  registryId: identifier,
  registryUrl: origin,
  integrity: (v: unknown) => typeof v === 'string' && /^(sha1|sha256|sha384|sha512)-[A-Za-z0-9+/=]{1,160}$/.test(v),
  integrityResult: enumeration('verified', 'not-checked'),
  provenanceResult: enumeration('not-verified'),
  classification: enumeration('official', 'community'),
  permissionAdditions: permissions,
  permissionRemovals: permissions,
  migrationOutcome: enumeration('pending-restart', 'not-run', 'not-applicable', 'succeeded', 'failed'),
  activationOutcome: enumeration('restart-requested', 'quarantined', 'removed', 'not-attempted', 'failed', 'succeeded'),
  restartRequested: flag,
  rollbackOutcome: enumeration('not-needed', 'succeeded', 'failed', 'unknown'),
  updateOverride: enumeration('inherit', 'off', 'patch', 'minor', 'follow'),
  candidate: (v: unknown) => v === '' || exactVersion(v),
  checkState: enumeration('up-to-date', 'available', 'blocked', 'failed'),
};

// Never the key itself: its fingerprint and kind only.
const licenseKeyFields: Record<string, Check> = {
  settingKey: enumeration('app.licenseKeys'),
  licenseKeyId: (v: unknown) => typeof v === 'string' && /^[0-9a-f]{12}$/.test(v),
  licenseKeyKind: enumeration('nonProfit', 'commercial'),
};

// A key the license server added or removed: the license's id and the key's fingerprint, never the key.
const managedLicenseKeyFields: Record<string, Check> = {
  ...licenseKeyFields,
  settingKey: enumeration('app.managedLicenseKeys'),
  licenseId: (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 100,
  origin: enumeration('license-server'),
};

export const rules: Record<string, { subject: string; fields: Record<string, Check> }> = {
  'settings.updated': { subject: 'setting', fields: settings },
  'settings.api_key.generated': {
    subject: 'setting',
    fields: { settingKey: enumeration('metrics.apiKeyConfigured'), configured: flag },
  },
  'settings.api_key.deleted': {
    subject: 'setting',
    fields: { settingKey: enumeration('metrics.apiKeyConfigured'), configured: flag },
  },
  'settings.license_key.added': { subject: 'setting', fields: licenseKeyFields },
  'settings.license_key.removed': { subject: 'setting', fields: licenseKeyFields },
  'settings.managed_license_key.added': { subject: 'setting', fields: managedLicenseKeyFields },
  'settings.managed_license_key.removed': { subject: 'setting', fields: managedLicenseKeyFields },
};

for (const action of ['updated', 'reset']) {
  rules[`email_template.${action}`] = { subject: 'email-template', fields: template };
  rules[`email_layout.${action}`] = { subject: 'email-layout', fields: {} };
}
rules['email_template.translations_set'] = {
  subject: 'email-template',
  fields: { ...template, locale, translationCount: count },
};
rules['email_template.translations_deleted'] = { subject: 'email-template', fields: { ...template, locale } };
for (const action of ['created', 'updated', 'deleted'])
  rules[`mqtt_server.${action}`] = { subject: 'mqtt-server', fields: mqtt };
// The payload is never recorded, only the topic and its size.
rules['mqtt_server.message_subscribe'] = { subject: 'mqtt-server', fields: { serverName: text, topic: text } };
rules['mqtt_server.message_publish'] = {
  subject: 'mqtt-server',
  fields: {
    serverName: text,
    topic: text,
    size: count,
    qos: (v: unknown) => v === 0 || v === 1 || v === 2,
    retain: flag,
  },
};
rules['mqtt_server.scada_updated'] = {
  subject: 'mqtt-server',
  fields: {
    serverName: text,
    enabled: flag,
    sparkplugGroupId: text,
    edgeNodeId: text,
    primaryHostId: text,
    // Comma separated names of the categories, and of the plugins, that are switched on or off.
    categories: text,
    disabledPlugins: text,
    personalData: enumeration('off', 'pseudonym', 'name'),
    publishValuesAfterBirth: flag,
  },
};
rules['mqtt_server.scada_secret_regenerated'] = { subject: 'mqtt-server', fields: { serverName: text } };
// Never an address, header or message: they may hold a login.
const customDevice = { deviceId: identifier, deviceKind: enumeration('http', 'mqtt'), deviceName: text };
for (const action of ['created', 'updated', 'deleted'])
  rules[`custom_device.${action}`] = {
    subject: 'custom-device',
    fields: { ...customDevice, connections: count, states: count, events: count, actions: count },
  };
rules['custom_device.action_tested'] = {
  subject: 'custom-device',
  fields: {
    ...customDevice,
    actionName: text,
    // The server only, or the topic the message went to.
    target: text,
    actionOutcome: enumeration('confirmed', 'sent', 'rejected', 'unconfirmed', 'refused', 'unreachable'),
  },
};
// A device of any provider tried out, renamed or deleted on its device page.
rules['device.action_tested'] = {
  subject: 'device',
  fields: {
    provider: text,
    deviceId: text,
    deviceName: text,
    partKey: text,
    actionName: text,
    // The arguments as given, as one line of JSON.
    arguments: text,
    actionOutcome: enumeration('confirmed', 'sent', 'rejected', 'unconfirmed', 'refused', 'unreachable'),
  },
};
// After an interruption Attraccess did the action again that a flow had done last.
rules['device.state_restored'] = {
  subject: 'device',
  fields: {
    provider: text,
    deviceId: text,
    deviceName: text,
    partKey: text,
    actionName: text,
    actionOutcome: enumeration('confirmed', 'sent', 'rejected', 'unconfirmed'),
  },
};
rules['device.interruption_updated'] = {
  subject: 'device',
  fields: {
    provider: text,
    deviceId: text,
    deviceName: text,
    afterInterruption: enumeration('restore', 'off', 'none'),
    previousAfterInterruption: enumeration('restore', 'off', 'none'),
  },
};
rules['device.renamed'] = {
  subject: 'device',
  fields: { provider: text, deviceId: text, deviceName: text, previousName: text },
};
for (const action of ['picture_uploaded', 'picture_removed', 'deleted'])
  rules[`device.${action}`] = { subject: 'device', fields: { provider: text, deviceId: text, deviceName: text } };
Object.assign(rules, devicePinRules({ text, positive }));
for (const action of ['added', 'removed', 'tested'])
  rules[`plugin.registry_${action}`] = { subject: 'plugin-registry', fields: registry };
for (const action of [
  'installed',
  'removed',
  'replaced',
  'spec_updated',
  'update_override_updated',
  'checked',
  'activation_completed',
])
  rules[`plugin.${action}`] = { subject: 'plugin-package', fields: pkg };
rules['plugin.update_policy_updated'] = { subject: 'plugin-policy', fields: policy };
rules['plugin.package_policy_updated'] = { subject: 'plugin-package', fields: pkg };
// No error message: it is free text that may quote broker URLs or credentials.
rules['plugin.startup_failed'] = {
  subject: 'plugin-package',
  fields: {
    pluginId: identifier,
    pluginName: text,
    pluginVersion: text,
    failurePhase: enumeration(...PLUGIN_FAILURE_PHASES),
    restartRequested: flag,
  },
};
rules['plugin.zip_uploaded'] = {
  subject: 'plugin-package',
  fields: { pluginName: text, pluginVersion: text, restartRequested: flag },
};
rules['plugin.zip_deleted'] = {
  subject: 'plugin-package',
  fields: { pluginId: identifier, pluginName: text, pluginVersion: text, restartRequested: flag },
};
// The data of a plugin deleted on uninstall or later, from the data of removed plugins (ATT-1529). Counts only.
rules['plugin.data_deleted'] = {
  subject: 'plugin-package',
  fields: {
    pluginId: identifier,
    pluginName: text,
    tables: count,
    readers: count,
    bleEndpoints: count,
    protected: flag,
    source: enumeration('uninstall', 'removed-plugin'),
  },
};
rules['plugin.retry_requested'] = {
  subject: 'plugin-package',
  fields: { pluginId: identifier, pluginName: text, pluginVersion: text, restartRequested: flag },
};
rules['plugin.restart_requested'] = {
  subject: 'plugin-system',
  fields: { pendingChanges: flag, restartRequested: flag },
};

export const ADMINISTRATION_AUDIT_ACTIONS = Object.keys(rules) as AdministrationAuditAction[];

export type AdministrationAuditAction =
  | 'settings.updated'
  | 'settings.api_key.generated'
  | 'settings.api_key.deleted'
  | 'settings.license_key.added'
  | 'settings.license_key.removed'
  | 'settings.managed_license_key.added'
  | 'settings.managed_license_key.removed'
  | `email_template.${'updated' | 'reset' | 'translations_set' | 'translations_deleted'}`
  | `email_layout.${'updated' | 'reset'}`
  | `mqtt_server.${'created' | 'updated' | 'deleted' | 'message_subscribe' | 'message_publish'}`
  | `mqtt_server.scada_${'updated' | 'secret_regenerated'}`
  | `custom_device.${'created' | 'updated' | 'deleted' | 'action_tested'}`
  | `device.${'action_tested' | 'state_restored' | 'interruption_updated' | 'renamed' | 'deleted' | 'picture_uploaded' | 'picture_removed'}`
  | DevicePinAuditAction
  | `plugin.registry_${'added' | 'removed' | 'tested'}`
  | `plugin.${
      | 'installed'
      | 'removed'
      | 'replaced'
      | 'spec_updated'
      | 'update_override_updated'
      | 'checked'
      | 'activation_completed'
      | 'update_policy_updated'
      | 'package_policy_updated'
      | 'zip_uploaded'
      | 'zip_deleted'
      | 'data_deleted'
      | 'retry_requested'
      | 'startup_failed'
      | 'restart_requested'}`;

/** Numeric grouping key for public string-keyed subjects; retain the original key in event details.
 * This persisted identifier hash is never a password hash; changing it would split audit history. */
export function auditSubjectKeyId(value: string): number {
  return Number.parseInt(createHash('sha256').update(value).digest('hex').slice(0, 13), 16) || 1;
}

function administrationEventFields(input: AdministrationAuditInput): AdministrationAuditInput | null {
  if (!input || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) return null;
  const source: Record<string, unknown> = {};
  const allowed = [
    'action',
    'actorId',
    'authenticationMethod',
    'apiTokenId',
    'subjectType',
    'subjectId',
    'outcome',
    'details',
    'operationId',
  ];
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== 'string' || !allowed.includes(key)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !('value' in descriptor)) return null;
    source[key] = descriptor.value;
  }
  return source as unknown as AdministrationAuditInput;
}

function administrationDetails(
  input: AdministrationAuditInput,
  rule: (typeof rules)[string],
): Record<string, string | number> | null {
  if (!input.details || ![Object.prototype, null].includes(Object.getPrototypeOf(input.details))) return null;
  const details: Record<string, string | number> = {};
  for (const key of Reflect.ownKeys(input.details)) {
    if (typeof key !== 'string' || !Object.hasOwn(rule.fields, key)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(input.details, key);
    if (!descriptor || !('value' in descriptor) || !rule.fields[key](descriptor.value)) return null;
    details[key] = descriptor.value;
  }
  return details;
}

/**
 * What the host does without a user: installing a plugin update, restarting for it, reporting how it activated,
 * disabling a plugin that failed during startup, applying the license keys the license server sends and restoring a
 * device after an interruption. And what somebody did with the PIN of a PC or iPad: nobody knows who.
 */
const SYSTEM_ACTIONS: readonly string[] = [
  'settings.managed_license_key.added',
  'settings.managed_license_key.removed',
  'plugin.replaced',
  'plugin.restart_requested',
  'plugin.activation_completed',
  'plugin.startup_failed',
  ...DEVICE_PIN_SYSTEM_ACTIONS,
  'device.state_restored',
];

function validActor(input: AdministrationAuditInput): boolean {
  if (input.actorId !== null) return positive(input.actorId);
  return (
    SYSTEM_ACTIONS.includes(input.action) && input.authenticationMethod === undefined && input.apiTokenId === undefined
  );
}

export function projectAdministrationAuditEvent(input: AdministrationAuditInput): AdministrationAuditInput | null {
  try {
    const source = administrationEventFields(input);
    if (!source) return null;
    input = source;
    if (
      input.operationId !== undefined &&
      (typeof input.operationId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.operationId))
    )
      return null;
    const rule = rules[input.action];
    if (!rule || input.subjectType !== rule.subject || !validActor(input) || !positive(input.subjectId)) return null;
    const method = input.authenticationMethod ?? 'session';
    if (
      !isAuthenticationMethod(method) ||
      (method === 'api-token' && !positive(input.apiTokenId)) ||
      (method !== 'api-token' && input.apiTokenId !== undefined) ||
      (input.outcome !== undefined && !['succeeded', 'failed'].includes(input.outcome))
    )
      return null;
    const details = administrationDetails(input, rule);
    if (!details) return null;
    if (
      input.action === 'settings.updated' &&
      (!Object.hasOwn(details, 'settingKey') || !Object.hasOwn(details, 'before') || !Object.hasOwn(details, 'after'))
    )
      return null;
    if (
      input.action === 'settings.updated' &&
      ![details.before, details.after].every((value) => safeSettingValue(String(details.settingKey), value))
    )
      return null;
    if (Buffer.byteLength(JSON.stringify(details), 'utf8') > 4096) return null;
    return { ...input, details };
  } catch {
    return null;
  }
}

/** Audit values of the network restriction: IP ranges, a header name and role action lists, never free text. */
function safeNetworkRestrictionValue(key: string, value: string): boolean {
  if (key === 'networkRestriction.ipSource') return value === 'client' || value === 'header';
  if (key === 'networkRestriction.headerName') return NETWORK_RESTRICTION_HEADER_NAME_PATTERN.test(value);
  // A list too long for one value is recorded as what was removed and what was added; long values end in an ellipsis.
  if (key === 'networkRestriction.allowedRanges') return /^(?:(?:removed|added): )?[0-9A-Za-z:./%_,-]*…?$/.test(value);
  if (key === 'networkRestriction.roleActions') return /^[A-Za-z0-9_.-]+: [a-z.,]*…?$/.test(value);
  return false;
}

/**
 * Audit values of the server settings that are not plain numbers. A list too long for one value is recorded as what was
 * removed and what was added; long values end in an ellipsis. The origins are the ones `URL.origin` returns: printable
 * ASCII without the characters a host name cannot have.
 */
const SAFE_SERVER_VALUES: Readonly<Record<string, (value: string) => boolean>> = {
  'server.frontendUrl': (value) => value === safeAuditOrigin(value),
  'server.trustedOrigins': (value) => /^(?:(?:removed|added): )?(?:(?![<>?#@|^%\\])[!-~])*…?$/.test(value),
  'server.trustProxy': (value) => /^(?:(?:removed|added): )?[0-9A-Za-z:/., ]*…?$/.test(value),
  'server.mcpOauthClients': (value) => /^[0-9A-Za-z._~,-]*…?$/.test(value),
};

/** Plugin domain names, or for a list too long for one value what was removed and what was added. */
const PLUGIN_DOMAIN_LIST = new RegExp(
  `^(?:(?:removed|added): )?(?:${AUDIT_DOMAIN_NAME}(?:,${AUDIT_DOMAIN_NAME})*)?(?:,?…)?$`,
);

function safeSettingValue(key: string, value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (key === 'app.defaultLanguage') return value === 'en' || value === 'de';
  if (key === 'resources.activityVisibility') return value === 'all' || value === 'introduced';
  if (key === 'resources.listVisibility') return value === 'authenticated' || value === 'permitted-only';
  if (key === 'attractap.cardWriterMode') return ['all', 'selected', 'secured'].includes(value);
  if (key === 'attractap.allowUidOnlyCards') return value === 'true' || value === 'false';
  if (key === 'attractap.cardWriterReaders') return /^(?:\d+(?:,\d+)*)?$/.test(value);
  if (key.startsWith('networkRestriction.') && !key.endsWith('.enabled'))
    return safeNetworkRestrictionValue(key, value);
  if (value === '') return true;
  if (Object.hasOwn(SAFE_SERVER_VALUES, key)) return SAFE_SERVER_VALUES[key](value);
  if (['app.url', 'app.publicInternetUrl'].includes(key)) return value === safeAuditOrigin(value);
  if (key === 'smtp.host') return value === safeAuditHost(value);
  if (key === 'smtp.from') return value === 'configured' || value === safeAuditSender(value);
  if (key === 'smtp.service') return ['SMTP', 'Outlook365'].includes(value);
  if (key === 'audit.domains') return /^[a-z]+(?:,[a-z]+)*$/.test(value);
  if (key === 'audit.plugin_domains_disabled') return PLUGIN_DOMAIN_LIST.test(value);
  if (
    /Configured$|Changed$|^audit\.pin_photos_|\.enabled$|\.secure$|\.exponentialBackoff$|^metrics\.toggles\./.test(key)
  )
    return ['true', 'false', 'null'].includes(value);
  return /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value));
}
