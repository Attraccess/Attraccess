import { dataFields, positive, uuid, isAuthenticationMethod } from './projection';
import { SsoEmailLinking, type AuthenticationMethod } from '@attraccess/application-models';

/** Projection input of an sso-domain event. */
export type SsoAuditInput = {
  action: string;
  operationId: string;
  actorId: number | null;
  authenticationMethod: AuthenticationMethod | null;
  apiTokenId?: number;
  subject: { type: 'sso.provider' | 'user'; id: number };
  details: Record<string, string>;
};

const EMAIL_LINKING_MODES: unknown[] = Object.values(SsoEmailLinking);
const NAME_CLAIM_KEYS = ['firstNameClaimPath', 'lastNameClaimPath'] as const;
const OIDC_OPTIONAL_URLS = ['endSessionURL', 'jwksURL'] as const;

/** How many of the keys that older snapshots lack are present. */
function optionalKeyCount(config: Record<string, unknown>, keys: readonly string[]): number {
  return keys.filter((key) => key in config).length;
}

export function stringArray(value: unknown, max = 100): boolean {
  return (
    Array.isArray(value) &&
    value.length <= max &&
    value.every((entry) => typeof entry === 'string' && entry.length <= 255)
  );
}

export function roleMappings(value: unknown): boolean {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const summary = dataFields(value, ['mappedRoleCount', 'externalValueCount', 'truncated']);
    if (summary && Reflect.ownKeys(summary).length === 3) {
      return (
        Number.isInteger(summary.mappedRoleCount) &&
        (summary.mappedRoleCount as number) >= 0 &&
        Number.isInteger(summary.externalValueCount) &&
        (summary.externalValueCount as number) >= 0 &&
        summary.truncated === true
      );
    }
  }
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length > 100 || keys.some((key) => typeof key !== 'string')) return false;
  return keys.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return (
      typeof key === 'string' &&
      !!descriptor &&
      'value' in descriptor &&
      /^[a-z0-9][a-z0-9_-]{0,127}$/.test(key) &&
      stringArray(descriptor.value)
    );
  });
}

export function safeUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export function opaqueSamlEntityId(value: unknown): boolean {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 96 ||
    Array.from(value).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  )
    return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return true;
  }
}

/** An endpoint: its URL, or empty when `omitted` names it. */
function recordedUrl(config: Record<string, unknown>, key: string): boolean {
  return safeUrl(config[key]) || (config[key] === '' && omittedField(config.omitted, key));
}

/** An endpoint that may be unset (null), or missing from snapshots recorded before it was included. */
function recordedOptionalUrl(config: Record<string, unknown>, key: string): boolean {
  return (config[key] ?? null) === null || recordedUrl(config, key);
}

function recordedEntityId(config: Record<string, unknown>, key: string): boolean {
  return opaqueSamlEntityId(config[key]) || (config[key] === '' && omittedField(config.omitted, key));
}

export function omissionMetadata(value: unknown, allowed: readonly string[]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = value as Record<string, unknown>;
  return (
    Object.keys(fields).every((key) => allowed.includes(key)) &&
    Object.values(fields).every((metadata) => {
      const entry = dataFields(metadata, ['byteLength', 'count']);
      if (!entry || Object.keys(entry).length === 0) return false;
      return (
        (entry.byteLength === undefined ||
          (Number.isSafeInteger(entry.byteLength) && (entry.byteLength as number) >= 0)) &&
        (entry.count === undefined || (Number.isInteger(entry.count) && (entry.count as number) >= 0))
      );
    })
  );
}

export function omittedField(value: unknown, field: string): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, field);
}

export function providerSnapshot(value: unknown): boolean {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 1800) return false;
  try {
    const snapshot = dataFields(JSON.parse(value), ['id', 'name', 'type', 'configuration']);
    return (
      !!snapshot &&
      Reflect.ownKeys(snapshot).length === 4 &&
      positive(snapshot.id) &&
      typeof snapshot.name === 'string' &&
      snapshot.name.length > 0 &&
      snapshot.name.length <= 255 &&
      (snapshot.type === 'oidc' || snapshot.type === 'saml') &&
      providerConfiguration(snapshot.type, snapshot.configuration)
    );
  } catch {
    return false;
  }
}

export function providerConfiguration(type: unknown, value: unknown): boolean {
  if (type === 'oidc') return oidcProviderConfiguration(value);
  if (type === 'saml') return samlProviderConfiguration(value);
  return false;
}

export function oidcProviderConfiguration(value: unknown): boolean {
  const config = dataFields(value, [
    'issuer',
    'authorizationURL',
    'tokenURL',
    'userInfoURL',
    'endSessionURL',
    'jwksURL',
    'signingAlgorithms',
    'clientId',
    'clientSecretConfigured',
    'scopes',
    'usernameClaimPaths',
    'emailClaimPaths',
    'roleClaimPaths',
    'firstNameClaimPath',
    'lastNameClaimPath',
    'roleMappings',
    'emailLinking',
    'omitted',
  ]);
  return (
    !!config &&
    // these keys are absent from snapshots recorded before they were included
    Reflect.ownKeys(config).length ===
      11 +
        optionalKeyCount(config, [
          'roleClaimPaths',
          'signingAlgorithms',
          'emailLinking',
          ...OIDC_OPTIONAL_URLS,
          ...NAME_CLAIM_KEYS,
        ]) &&
    (config.emailLinking === undefined || EMAIL_LINKING_MODES.includes(config.emailLinking)) &&
    NAME_CLAIM_KEYS.every((key) => (config[key] ?? null) === null || typeof config[key] === 'string') &&
    ['issuer', 'authorizationURL', 'tokenURL', 'userInfoURL'].every((key) => recordedUrl(config, key)) &&
    OIDC_OPTIONAL_URLS.every((key) => recordedOptionalUrl(config, key)) &&
    typeof config.clientId === 'string' &&
    config.clientId.length <= 96 &&
    typeof config.clientSecretConfigured === 'boolean' &&
    [
      config.scopes,
      config.usernameClaimPaths,
      config.emailClaimPaths,
      config.roleClaimPaths ?? null,
      config.signingAlgorithms ?? null,
    ].every((field) => field === null || stringArray(field)) &&
    (config.roleMappings === null || roleMappings(config.roleMappings)) &&
    omissionMetadata(config.omitted, [
      'name',
      'issuer',
      'authorizationURL',
      'tokenURL',
      'userInfoURL',
      'endSessionURL',
      'jwksURL',
      'signingAlgorithms',
      'clientId',
      'scopes',
      'usernameClaimPaths',
      'emailClaimPaths',
      'roleClaimPaths',
      'firstNameClaimPath',
      'lastNameClaimPath',
    ])
  );
}

export function samlProviderConfiguration(value: unknown): boolean {
  const config = dataFields(value, [
    'entryPoint',
    'issuer',
    'audience',
    'idpIssuer',
    'logoutURL',
    'signRequest',
    'wantAssertionsSigned',
    'wantAuthnResponseSigned',
    'forceAuthn',
    'emailAttributeKeys',
    'roleAttributeKeys',
    'firstNameClaimPath',
    'lastNameClaimPath',
    'roleMappings',
    'signingMaterial',
    'omitted',
  ]);
  const material =
    config &&
    dataFields(config.signingMaterial, [
      'identityProviderCertificateConfigured',
      'provisioningSecretConfigured',
      'signingCertificateConfigured',
      'signingPrivateKeyConfigured',
    ]);
  return (
    !!config &&
    Reflect.ownKeys(config).length ===
      11 + optionalKeyCount(config, ['roleAttributeKeys', 'idpIssuer', 'logoutURL', ...NAME_CLAIM_KEYS]) &&
    NAME_CLAIM_KEYS.every((key) => (config[key] ?? null) === null || typeof config[key] === 'string') &&
    !!material &&
    Reflect.ownKeys(material).length === 4 &&
    recordedUrl(config, 'entryPoint') &&
    recordedOptionalUrl(config, 'logoutURL') &&
    recordedEntityId(config, 'issuer') &&
    (config.audience === null || recordedEntityId(config, 'audience')) &&
    ((config.idpIssuer ?? null) === null || recordedEntityId(config, 'idpIssuer')) &&
    ['signRequest', 'wantAssertionsSigned', 'wantAuthnResponseSigned', 'forceAuthn'].every(
      (key) => typeof config[key] === 'boolean',
    ) &&
    [config.emailAttributeKeys, config.roleAttributeKeys ?? null].every(
      (field) => field === null || stringArray(field),
    ) &&
    (config.roleMappings === null || roleMappings(config.roleMappings)) &&
    omissionMetadata(config.omitted, [
      'name',
      'entryPoint',
      'issuer',
      'audience',
      'idpIssuer',
      'logoutURL',
      'emailAttributeKeys',
      'roleAttributeKeys',
      'firstNameClaimPath',
      'lastNameClaimPath',
    ]) &&
    [
      'identityProviderCertificateConfigured',
      'provisioningSecretConfigured',
      'signingCertificateConfigured',
      'signingPrivateKeyConfigured',
    ].every((key) => typeof material[key] === 'boolean')
  );
}

export const ssoActions = new Set([
  'sso.provider.created',
  'sso.provider.updated',
  'sso.provider.deleted',
  'sso.provisioning.sessions_revoked',
  'sso.provisioning.user_created',
  'sso.provisioning.user_linked',
  'sso.provisioning.user_deleted',
  'sso.provisioning.permissions_synced',
]);

export function providerChanges(value: unknown): boolean {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 1800) return false;
  try {
    const changes = dataFields(JSON.parse(value), ['changed', 'rotated']);
    return (
      !!changes &&
      Reflect.ownKeys(changes).length === 2 &&
      stringArray(changes.changed, 20) &&
      stringArray(changes.rotated, 5) &&
      (changes.changed as string[]).every((field) => /^(name|configuration\.[a-zA-Z]+)$/.test(field)) &&
      (changes.rotated as string[]).every((field) =>
        [
          'clientSecret',
          'provisioningSecret',
          'identityProviderCertificate',
          'signingCertificate',
          'signingPrivateKey',
        ].includes(field),
      )
    );
  } catch {
    return false;
  }
}

export function roleDelta(value: unknown): boolean {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 1800) return false;
  try {
    const delta = dataFields(JSON.parse(value), ['added', 'removed', 'updated']);
    if (!delta || Reflect.ownKeys(delta).length !== 3) return false;
    const names = Object.values(delta);
    if (!names.every((roles) => Array.isArray(roles) && roles.length <= 100)) return false;
    const values = names.flat() as unknown[];
    return values.every((role) => typeof role === 'string' && /^[a-z0-9][a-z0-9_-]{0,127}$/.test(role));
  } catch {
    return false;
  }
}

export function provisioningChange(action: string, value: unknown): boolean {
  if (action === 'sso.provisioning.permissions_synced') return roleDelta(value);
  if (typeof value !== 'string') return false;
  try {
    const change = dataFields(JSON.parse(value), ['sessionsRevoked', 'userCreated', 'userLinked', 'userDeleted']);
    return (
      !!change &&
      Reflect.ownKeys(change).length === 1 &&
      (action === 'sso.provisioning.sessions_revoked'
        ? change.sessionsRevoked === true
        : action === 'sso.provisioning.user_created'
          ? change.userCreated === true
          : action === 'sso.provisioning.user_linked'
            ? change.userLinked === true
            : change.userDeleted === true)
    );
  } catch {
    return false;
  }
}

/** What happened to the role assignments of a deleted provider: the choice and counts, no names. */
export function providerRoleRelease(value: unknown): boolean {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 200) return false;
  try {
    const release = dataFields(JSON.parse(value), ['handling', 'affectedUsers', 'administratorKept']);
    return (
      !!release &&
      Reflect.ownKeys(release).length === 3 &&
      (release.handling === null || release.handling === 'delete' || release.handling === 'convert') &&
      Number.isSafeInteger(release.affectedUsers) &&
      (release.affectedUsers as number) >= 0 &&
      typeof release.administratorKept === 'boolean'
    );
  } catch {
    return false;
  }
}

/** What happened to the users of a deleted provider: the choice and counts, no names. */
export function providerUserRelease(value: unknown): boolean {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 200) return false;
  try {
    const release = dataFields(JSON.parse(value), ['handling', 'linked', 'kept', 'deleted']);
    return (
      !!release &&
      Reflect.ownKeys(release).length === 4 &&
      (release.handling === null || release.handling === 'keep' || release.handling === 'delete') &&
      [release.linked, release.kept, release.deleted].every(
        (count) => Number.isSafeInteger(count) && (count as number) >= 0,
      )
    );
  } catch {
    return false;
  }
}

export function validSsoDetails(
  event: Record<string, unknown>,
  subject: Record<string, unknown>,
  details: Record<string, unknown>,
): boolean {
  const detailKeys = Object.keys(details).sort().join(',');
  if (
    event.action === 'sso.provider.created' &&
    (detailKeys !== 'after,before' ||
      subject.type !== 'sso.provider' ||
      details.before !== 'null' ||
      !providerSnapshot(details.after))
  )
    return false;
  if (
    event.action === 'sso.provider.deleted' &&
    // `roles` and `users` are absent from events recorded before they existed
    ((detailKeys !== 'after,before' &&
      detailKeys !== 'after,before,roles' &&
      detailKeys !== 'after,before,roles,users') ||
      (details.roles !== undefined && !providerRoleRelease(details.roles)) ||
      (details.users !== undefined && !providerUserRelease(details.users)) ||
      subject.type !== 'sso.provider' ||
      !providerSnapshot(details.before) ||
      details.after !== 'null')
  )
    return false;
  if (
    event.action === 'sso.provider.updated' &&
    (detailKeys !== 'after,before,changes' ||
      subject.type !== 'sso.provider' ||
      !providerSnapshot(details.before) ||
      !providerSnapshot(details.after) ||
      !providerChanges(details.changes))
  )
    return false;
  if (
    (event.action as string).startsWith('sso.provisioning.') &&
    (detailKeys !== 'changes,provider' ||
      subject.type !== 'user' ||
      !providerSnapshot(details.provider) ||
      !provisioningChange(event.action as string, details.changes))
  )
    return false;
  return true;
}

export function projectSsoAuditEvent(input: unknown): SsoAuditInput | null {
  const event = dataFields(input, [
    'action',
    'operationId',
    'actorId',
    'authenticationMethod',
    'apiTokenId',
    'subject',
    'details',
  ]);
  if (!event || !ssoActions.has(event.action as string) || !uuid(event.operationId)) return null;
  if (event.actorId === null) {
    if (event.authenticationMethod !== null || event.apiTokenId !== undefined) return null;
  } else if (!positive(event.actorId) || !isAuthenticationMethod(event.authenticationMethod)) {
    return null;
  }
  if (event.authenticationMethod === 'api-token' ? !positive(event.apiTokenId) : event.apiTokenId !== undefined)
    return null;
  const providerLifecycle = (event.action as string).startsWith('sso.provider.');
  if (providerLifecycle ? event.actorId === null : event.actorId !== null) return null;
  const subject = dataFields(event.subject, ['type', 'id']);
  const details = dataFields(event.details, ['before', 'after', 'provider', 'changes', 'roles', 'users']);
  if (!subject || !positive(subject.id) || (subject.type !== 'sso.provider' && subject.type !== 'user') || !details)
    return null;
  if (
    Object.values(details).some((value) => typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 1800) ||
    Buffer.byteLength(JSON.stringify(details), 'utf8') > 4096
  )
    return null;
  if (!validSsoDetails(event, subject, details)) return null;
  return {
    action: event.action as string,
    operationId: event.operationId as string,
    actorId: event.actorId as number | null,
    authenticationMethod: event.authenticationMethod as SsoAuditInput['authenticationMethod'],
    ...(event.apiTokenId === undefined ? {} : { apiTokenId: event.apiTokenId as number }),
    subject: { type: subject.type as 'sso.provider' | 'user', id: subject.id as number },
    details: details as Record<string, string>,
  };
}
