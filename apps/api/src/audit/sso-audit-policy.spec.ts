import { SSOProviderType } from '@attraccess/application-models';
import { randomUUID } from 'node:crypto';
import { ssoAuditSnapshot, ssoProviderAuditEvent } from '../users-and-auth/auth/sso/audit/provider-audit';
import { projectSsoAuditEvent } from './audit-policy';
import { projectAuditRow } from './recorder/audit-row';

describe('SSO audit policy', () => {
  const provider = JSON.stringify({
    id: 4,
    name: 'Workforce',
    type: 'oidc',
    configuration: {
      issuer: 'https://idp.example.com',
      authorizationURL: 'https://idp.example.com/authorize',
      tokenURL: 'https://idp.example.com/token',
      userInfoURL: 'https://idp.example.com/userinfo',
      clientId: 'client-id',
      clientSecretConfigured: true,
      scopes: ['email'],
      usernameClaimPaths: null,
      emailClaimPaths: null,
      roleMappings: { 'user-manager': ['admins'] },
      omitted: {},
    },
  });
  const delta = JSON.stringify({ added: ['user-manager'], removed: [], updated: [] });
  const providerChanges = JSON.stringify({ changed: ['configuration.issuer'], rotated: [] });
  it.each([
    ['sso.provisioning.sessions_revoked', 'sessionsRevoked'],
    ['sso.provisioning.user_created', 'userCreated'],
    ['sso.provisioning.user_linked', 'userLinked'],
    ['sso.provisioning.user_deleted', 'userDeleted'],
  ])('validates the exact provisioning change for %s', (action, key) => {
    const event = {
      action,
      operationId: randomUUID(),
      actorId: null,
      authenticationMethod: null,
      subject: { type: 'user' as const, id: 9 },
      details: { provider: provider, changes: JSON.stringify({ [key]: true }) },
    };
    expect(projectSsoAuditEvent(event)).not.toBeNull();
    for (const changes of ['{', '{}', JSON.stringify({ [key]: false }), JSON.stringify({ [key]: true, extra: true })]) {
      expect(projectSsoAuditEvent({ ...event, details: { provider: provider, changes } })).toBeNull();
    }
  });

  it('bounds the total encoded OIDC snapshot when individually valid fields exceed the envelope', () => {
    const url = 'https://example.test/' + 'a'.repeat(68);
    const strings = ['"'.repeat(18), '"'.repeat(18)];
    const snapshot = JSON.parse(
      ssoAuditSnapshot({
        id: 4,
        type: SSOProviderType.OIDC,
        name: '"'.repeat(40),
        oidcConfiguration: {
          issuer: url,
          authorizationURL: url,
          tokenURL: url,
          userInfoURL: url,
          clientId: '"'.repeat(40),
          scopes: strings,
          usernameClaimPaths: strings,
          emailClaimPaths: strings,
          roleMappings: { member: ['group'] },
        },
      } as never),
    );
    expect(snapshot.configuration.issuer).toBe('');
    expect(snapshot.configuration.scopes).toBeNull();
    expect(snapshot.configuration.omitted.issuer).toEqual({ byteLength: 89 });
    expect(snapshot.configuration.omitted.scopes.count).toBe(2);
    expect(Buffer.byteLength(JSON.stringify(JSON.stringify(snapshot)))).toBeLessThanOrEqual(1300);
  });

  it('projects a safe provider lifecycle snapshot', () => {
    expect(
      projectSsoAuditEvent({
        action: 'sso.provider.updated',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        subject: { type: 'sso.provider', id: 4 },
        details: { before: provider, after: provider, changes: providerChanges },
      }),
    ).toMatchObject({ action: 'sso.provider.updated', actorId: 7 });
  });

  it.each([
    ['off', true],
    ['unlinked', true],
    ['relink', true],
    ['everyone', false],
  ])('keeps the email linking mode "%s" of a provider: %s', (emailLinking, kept) => {
    const parsed = JSON.parse(provider);
    const snapshot = JSON.stringify({ ...parsed, configuration: { ...parsed.configuration, emailLinking } });
    const event = projectSsoAuditEvent({
      action: 'sso.provider.updated',
      operationId: randomUUID(),
      actorId: 7,
      authenticationMethod: 'session',
      subject: { type: 'sso.provider', id: 4 },
      details: {
        before: provider,
        after: snapshot,
        changes: JSON.stringify({ changed: ['configuration.emailLinking'], rotated: [] }),
      },
    });
    expect(event !== null).toBe(kept);
  });

  it('captures security material presence without retaining its values', () => {
    const snapshot = JSON.parse(
      ssoAuditSnapshot({
        id: 4,
        name: 'Workforce',
        type: SSOProviderType.SAML,
        samlConfiguration: {
          entryPoint: 'https://idp.example.com/sso',
          issuer: 'https://app.example.com',
          certificate: 'idp-certificate',
          provisioningSecret: 'provisioning-secret',
          spSigningCertificate: 'sp-certificate',
          spSigningKeyEncrypted: 'encrypted-private-key',
        },
      } as never),
    );

    expect(snapshot).toMatchObject({
      configuration: {
        signingMaterial: {
          identityProviderCertificateConfigured: true,
          provisioningSecretConfigured: true,
          signingCertificateConfigured: true,
          signingPrivateKeyConfigured: true,
        },
      },
    });
    expect(JSON.stringify(snapshot)).not.toContain('idp-certificate');
    expect(JSON.stringify(snapshot)).not.toContain('provisioning-secret');
    expect(JSON.stringify(snapshot)).not.toContain('sp-certificate');
    expect(JSON.stringify(snapshot)).not.toContain('encrypted-private-key');
  });

  it('normalizes an empty optional SAML audience so its audit event is retained', () => {
    const snapshot = ssoAuditSnapshot({
      id: 4,
      name: 'Workforce',
      type: SSOProviderType.SAML,
      samlConfiguration: {
        entryPoint: 'https://idp.example.com/sso',
        issuer: 'https://app.example.com',
        audience: '',
      },
    } as never);

    expect(JSON.parse(snapshot).configuration.audience).toBeNull();
    expect(
      projectSsoAuditEvent({
        action: 'sso.provider.created',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        subject: { type: 'sso.provider', id: 4 },
        details: { before: 'null', after: snapshot },
      }),
    ).not.toBeNull();
  });

  it('strips endpoint credentials, queries, and fragments while retaining a bounded mapping summary', () => {
    const snapshot = ssoAuditSnapshot({
      id: 4,
      name: 'Workforce',
      type: SSOProviderType.OIDC,
      oidcConfiguration: {
        issuer: 'https://user:password@idp.example.com/issuer?tenant=private#metadata',
        authorizationURL: 'https://user:password@idp.example.com/authorize?client_secret=private#fragment',
        tokenURL: 'https://idp.example.com/token?secret=private',
        userInfoURL: 'https://idp.example.com/userinfo#private',
        clientId: 'client',
        roleMappings: Object.fromEntries(
          Array.from({ length: 100 }, (_, index) => [
            `role-${index}`,
            Array.from({ length: 100 }, () => 'external-value'),
          ]),
        ),
      },
    } as never);

    expect(snapshot).not.toContain('user:password');
    expect(snapshot).not.toContain('client_secret');
    expect(snapshot).not.toContain('#');
    expect(snapshot.length).toBeLessThanOrEqual(1800);
    expect(JSON.parse(snapshot).configuration.roleMappings).toEqual({
      mappedRoleCount: 100,
      externalValueCount: 10000,
      truncated: true,
    });
    expect(
      projectSsoAuditEvent({
        action: 'sso.provider.created',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        subject: { type: 'sso.provider', id: 4 },
        details: { before: 'null', after: snapshot },
      }),
    ).not.toBeNull();
  });

  it('retains valid large SAML configurations with opaque entity IDs and omission metadata', () => {
    const snapshot = ssoAuditSnapshot({
      id: 4,
      name: 'Workforce',
      type: SSOProviderType.SAML,
      samlConfiguration: {
        entryPoint: 'https://idp.example.com/sso?private=value',
        issuer: 'urn:example:service-provider:'.concat('x'.repeat(200)),
        audience: 'urn:example:audience:'.concat('y'.repeat(200)),
        emailAttributeKeys: Array.from({ length: 100 }, (_, index) => `email-${index}`),
        roleMappings: Object.fromEntries(
          Array.from({ length: 100 }, (_, index) => [
            `role-${index}`,
            Array.from({ length: 100 }, () => 'external-value'),
          ]),
        ),
      },
    } as never);

    expect(Buffer.byteLength(snapshot, 'utf8')).toBeLessThanOrEqual(1800);
    expect(snapshot).not.toContain('private=value');
    expect(JSON.parse(snapshot).configuration).toMatchObject({
      issuer: '',
      audience: '',
      omitted: {
        issuer: { byteLength: expect.any(Number) },
        audience: { byteLength: expect.any(Number) },
        emailAttributeKeys: { count: 100 },
      },
    });
    expect(
      projectSsoAuditEvent({
        action: 'sso.provider.created',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        subject: { type: 'sso.provider', id: 4 },
        details: { before: 'null', after: snapshot },
      }),
    ).not.toBeNull();
  });

  it('rejects audit snapshots containing unsafe endpoint URL components', () => {
    const unsafeProvider = provider.replace(
      'https://idp.example.com',
      'https://user:password@idp.example.com?secret=value#fragment',
    );
    expect(
      projectSsoAuditEvent({
        action: 'sso.provider.created',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        subject: { type: 'sso.provider', id: 4 },
        details: { before: 'null', after: unsafeProvider },
      }),
    ).toBeNull();
  });

  it.each(['x', '界', '"', '\n'])(
    'retains full lifecycle events with an escaped maximum-length name (%j)',
    (character) => {
      const endpoint = `https://idp.example.test/${'x'.repeat(69)}`;
      const snapshot = ssoAuditSnapshot({
        id: 4,
        name: character.repeat(255),
        type: SSOProviderType.OIDC,
        oidcConfiguration: {
          issuer: endpoint,
          authorizationURL: endpoint,
          tokenURL: endpoint,
          userInfoURL: endpoint,
          clientId: 'x'.repeat(94),
          scopes: ['s'.repeat(90)],
          usernameClaimPaths: ['u'.repeat(90)],
          emailClaimPaths: ['e'.repeat(90)],
          roleMappings: { admin: ['a'.repeat(150)] },
        },
      } as never);
      const details = { before: snapshot, after: snapshot, changes: providerChanges };
      expect(Buffer.byteLength(JSON.stringify(snapshot), 'utf8')).toBeLessThanOrEqual(1300);
      expect(Buffer.byteLength(JSON.stringify(details), 'utf8')).toBeLessThanOrEqual(4096);
      expect(JSON.parse(snapshot).configuration.omitted.name).toBeDefined();
      expect(
        projectSsoAuditEvent({
          action: 'sso.provider.updated',
          operationId: randomUUID(),
          actorId: 7,
          authenticationMethod: 'session',
          subject: { type: 'sso.provider', id: 4 },
          details,
        }),
      ).not.toBeNull();
    },
  );

  it('strips URL credentials from SAML entity identifiers while preserving URNs', () => {
    const snapshot = ssoAuditSnapshot({
      id: 4,
      name: 'Workforce',
      type: SSOProviderType.SAML,
      samlConfiguration: {
        entryPoint: 'https://idp.example.test/sso',
        issuer: 'https://fixture-user:fixture-password@example.test?api_key=fixture-secret',
        audience: 'urn:attraccess:sp',
      },
    } as never);
    expect(snapshot).not.toContain('fixture-');
    expect(JSON.parse(snapshot).configuration).toMatchObject({
      issuer: 'https://example.test/',
      audience: 'urn:attraccess:sp',
    });
    expect(
      projectSsoAuditEvent({
        action: 'sso.provider.created',
        operationId: randomUUID(),
        actorId: 7,
        authenticationMethod: 'session',
        subject: { type: 'sso.provider', id: 4 },
        details: { before: 'null', after: snapshot },
      }),
    ).not.toBeNull();
  });

  it('does not let omission metadata authorize retained secrets or arbitrary field names', () => {
    const unsafe = JSON.parse(provider);
    unsafe.configuration.issuer = 'https://user:secret@example.test?token=private';
    unsafe.configuration.omitted = { issuer: { byteLength: 120 } };
    const event = {
      action: 'sso.provider.created',
      operationId: randomUUID(),
      actorId: 7,
      authenticationMethod: 'session' as const,
      subject: { type: 'sso.provider' as const, id: 4 },
      details: { before: 'null', after: JSON.stringify(unsafe) },
    };
    expect(projectSsoAuditEvent(event)).toBeNull();
    unsafe.configuration.issuer = '';
    unsafe.configuration.omitted['arbitrary-secret-field'] = { count: 1 };
    expect(projectSsoAuditEvent({ ...event, details: { ...event.details, after: JSON.stringify(unsafe) } })).toBeNull();
  });

  it('projects provider-origin role synchronization without a user actor', () => {
    expect(
      projectSsoAuditEvent({
        action: 'sso.provisioning.permissions_synced',
        operationId: randomUUID(),
        actorId: null,
        authenticationMethod: null,
        subject: { type: 'user', id: 9 },
        details: { provider: provider, changes: delta },
      }),
    ).toMatchObject({ action: 'sso.provisioning.permissions_synced', actorId: null, subject: { type: 'user', id: 9 } });
  });

  it('rejects secrets, malformed deltas, and provider-origin attribution', () => {
    for (const event of [
      {
        details: {
          before: provider,
          after: JSON.stringify({
            id: 4,
            name: 'Workforce',
            type: 'oidc',
            configuration: {
              issuer: 'https://idp.example.com',
              authorizationURL: 'https://idp.example.com/authorize',
              tokenURL: 'https://idp.example.com/token',
              userInfoURL: 'https://idp.example.com/userinfo',
              clientId: 'client-id',
              clientSecretConfigured: true,
              clientSecret: 'secret',
              scopes: [],
              usernameClaimPaths: null,
              emailClaimPaths: null,
              roleMappings: null,
            },
          }),
        },
      },
      {
        action: 'sso.provisioning.permissions_synced',
        subject: { type: 'user', id: 9 },
        details: { provider: provider, changes: JSON.stringify({ added: ['administrator'], removed: [] }) },
      },
      {
        action: 'sso.provisioning.permissions_synced',
        actorId: null,
        authenticationMethod: 'session',
        subject: { type: 'user', id: 9 },
        details: { provider: provider, changes: delta },
      },
      { details: { before: provider, after: provider, provider: provider } },
      {
        action: 'sso.provisioning.user_created',
        actorId: 7,
        authenticationMethod: 'session',
        subject: { type: 'user', id: 9 },
        details: { provider: provider, changes: JSON.stringify({ userCreated: true }) },
      },
    ]) {
      expect(
        projectSsoAuditEvent({
          action: 'sso.provider.updated',
          operationId: randomUUID(),
          actorId: 7,
          authenticationMethod: 'session',
          subject: { type: 'sso.provider', id: 4 },
          details: { before: provider, after: provider, changes: providerChanges },
          ...event,
        }),
      ).toBeNull();
    }
  });

  it('accepts a provider deletion with or without the role summary, and refuses anything else in it', () => {
    const deleted = (details: Record<string, string>) =>
      projectSsoAuditEvent({
        action: 'sso.provider.deleted',
        operationId: randomUUID(),
        actorId: 1,
        authenticationMethod: 'session',
        subject: { type: 'sso.provider', id: 1 },
        details: { before: provider, after: 'null', ...details },
      });
    const roles = (value: object) => ({ roles: JSON.stringify(value) });
    const summary = { handling: 'delete', affectedUsers: 2, administratorKept: true };

    // events recorded before the summary existed
    expect(deleted({})).not.toBeNull();
    expect(deleted(roles(summary))).not.toBeNull();
    expect(deleted(roles({ ...summary, handling: null, administratorKept: false }))).not.toBeNull();
    expect(deleted(roles({ ...summary, handling: 'other' }))).toBeNull();
    expect(deleted(roles({ ...summary, affectedUsers: -1 }))).toBeNull();
    expect(deleted(roles({ ...summary, username: 'someone' }))).toBeNull();

    // ATT-1852: what happened to the users, as counts
    const users = (value: object) => ({ ...roles(summary), users: JSON.stringify(value) });
    const release = { handling: 'delete', linked: 3, kept: 1, deleted: 2 };
    expect(deleted(users(release))).not.toBeNull();
    expect(deleted(users({ ...release, handling: null, linked: 0, kept: 0, deleted: 0 }))).not.toBeNull();
    expect(deleted(users({ ...release, handling: 'other' }))).toBeNull();
    expect(deleted(users({ ...release, deleted: -1 }))).toBeNull();
    expect(deleted(users({ ...release, emails: ['a@example.test'] }))).toBeNull();
  });

  describe('a change of a single provider field', () => {
    const actor = { id: 7, authenticationMethod: 'session' as const };
    const oidc = {
      issuer: 'https://idp.example.com/',
      authorizationURL: 'https://idp.example.com/authorize',
      tokenURL: 'https://idp.example.com/token',
      userInfoURL: 'https://idp.example.com/userinfo',
      clientId: 'client-id',
      endSessionURL: 'https://idp.example.com/logout',
      jwksURL: 'https://idp.example.com/jwks',
      signingAlgorithms: ['RS256'],
    };
    const saml = {
      entryPoint: 'https://idp.example.com/sso',
      issuer: 'https://app.example.com/',
      certificate: 'CERT',
      idpIssuer: 'urn:idp:old',
      logoutURL: 'https://idp.example.com/slo',
    };
    const type = SSOProviderType;
    const providerWith = (kind: SSOProviderType, configuration: object) =>
      ({
        id: 4,
        name: 'Workforce',
        type: kind,
        [kind === type.OIDC ? 'oidcConfiguration' : 'samlConfiguration']: configuration,
      }) as never;

    /** The entry the audit log stores for an update; fails when the event would be dropped. */
    function recordedUpdate(kind: SSOProviderType, before: object, after: object) {
      const event = ssoProviderAuditEvent('updated', actor, providerWith(kind, after), providerWith(kind, before));
      expect(event).not.toBeNull();
      expect(projectAuditRow(event)).toMatchObject({ domain: 'sso', action: 'sso.provider.updated' });
      const details = event?.details as Record<string, string>;
      return {
        changed: JSON.parse(details.changes).changed as string[],
        before: JSON.parse(details.before).configuration,
        after: JSON.parse(details.after).configuration,
      };
    }

    it.each([
      [type.OIDC, 'endSessionURL', 'https://new.example.com/logout'],
      [type.OIDC, 'endSessionURL', null],
      [type.OIDC, 'jwksURL', 'https://new.example.com/jwks'],
      [type.OIDC, 'jwksURL', null],
      [type.OIDC, 'signingAlgorithms', ['ES256', 'RS256']],
      [type.OIDC, 'signingAlgorithms', null],
      [type.SAML, 'idpIssuer', 'urn:idp:new'],
      [type.SAML, 'idpIssuer', null],
      [type.SAML, 'logoutURL', 'https://new.example.com/slo'],
      [type.SAML, 'logoutURL', null],
    ])('records the old and new value of %s %s (%j)', (kind, field, value) => {
      const stored: Record<string, unknown> = kind === type.OIDC ? oidc : saml;
      const entry = recordedUpdate(kind, stored, { ...stored, [field]: value });
      expect(entry.changed).toEqual([`configuration.${field}`]);
      expect(entry.before[field]).toEqual(stored[field]);
      expect(entry.after[field]).toEqual(value);
      // and the other way round
      expect(recordedUpdate(kind, { ...stored, [field]: value }, stored).after[field]).toEqual(stored[field]);
    });

    it.each([
      [type.OIDC, 'endSessionURL'],
      [type.OIDC, 'jwksURL'],
      [type.SAML, 'logoutURL'],
      [type.SAML, 'idpIssuer'],
    ])('keeps credentials, query and fragment of %s %s out of the entry', (kind, field) => {
      const stored = kind === type.OIDC ? oidc : saml;
      const entry = recordedUpdate(kind, stored, {
        ...stored,
        [field]: 'https://person:hidden@new.example.com/path?token=hidden#hidden',
      });
      expect(entry.after[field]).toBe('https://new.example.com/path');
      expect(JSON.stringify(entry)).not.toContain('hidden');
    });

    // Every field at a size that is just kept, or omitted, on its own, with characters that need escaping.
    it.each([
      ['x', 60],
      ['"', 40],
      ['界', 25],
      ['x', 400],
    ])('is recorded for a provider with large settings (%j times %i)', (character, length) => {
      const text = character.repeat(length);
      const url = `https://idp.example.com/${'x'.repeat(length)}`;
      const list = [text, 'y'];
      const mappings = { roleMappings: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`role-${i}`, list])) };
      const names = { firstNameClaimPath: text, lastNameClaimPath: text };
      const largeOidc = {
        ...mappings,
        ...names,
        ...{ issuer: url, authorizationURL: url, tokenURL: url, userInfoURL: url, endSessionURL: url, jwksURL: url },
        clientId: text,
        clientSecret: 'enc',
        ...{ scopes: list, usernameClaimPaths: list, emailClaimPaths: list, roleClaimPaths: list },
        signingAlgorithms: ['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512', 'PS256', 'PS384', 'PS512', 'EdDSA'],
      };
      const largeSaml = {
        ...mappings,
        ...names,
        ...{ entryPoint: url, logoutURL: url, issuer: text, idpIssuer: text, audience: text, certificate: 'CERT' },
        ...{ emailAttributeKeys: list, roleAttributeKeys: list },
      };
      for (const field of ['endSessionURL', 'jwksURL', 'signingAlgorithms'])
        expect(recordedUpdate(type.OIDC, largeOidc, { ...largeOidc, [field]: null }).changed).toHaveLength(1);
      for (const field of ['idpIssuer', 'logoutURL'])
        expect(recordedUpdate(type.SAML, largeSaml, { ...largeSaml, [field]: null }).changed).toHaveLength(1);
      // Everything at once, which also needs the longest list of changed fields.
      const reset = (config: object) => Object.fromEntries(Object.keys(config).map((key) => [key, `${url}/new`]));
      const lists = { scopes: ['a'], usernameClaimPaths: ['a'], emailClaimPaths: ['a'], roleClaimPaths: ['a'] };
      const all = { ...reset(largeOidc), ...lists, ...mappings, signingAlgorithms: ['ES256'] };
      expect(recordedUpdate(type.OIDC, largeOidc, all).changed.length).toBeGreaterThan(12);
    });

    it.each([
      [type.OIDC, 'issuer'],
      [type.OIDC, 'authorizationURL'],
      [type.OIDC, 'tokenURL'],
      [type.OIDC, 'userInfoURL'],
      [type.SAML, 'entryPoint'],
      [type.SAML, 'issuer'],
    ])('is recorded when a blank or unusable %s %s is repaired', (kind, field) => {
      const stored = kind === type.OIDC ? oidc : saml;
      for (const broken of ['', 'n/a\u0000']) {
        const entry = recordedUpdate(kind, { ...stored, [field]: broken }, stored);
        expect(entry.changed).toEqual([`configuration.${field}`]);
        expect(entry.before[field]).toBe('');
        expect(entry.before.omitted).toEqual({ [field]: { byteLength: broken.length } });
        expect(entry.after.omitted).toEqual({});
      }
    });
  });
});
