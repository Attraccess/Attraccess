import {
  SAML_TEST_REQUEST_ID,
  buildSamlModuleRef,
  registerSsosamlStrategyFixture,
  type SamlProfile,
} from './saml.strategy.ssosaml-strategy.test-fixture';
import { ModuleRef } from '@nestjs/core';
import type { SsoProviderRecord } from '@attraccess/application-models';
import { SSOProviderType } from '@attraccess/application-models';
import { SSOSamlStrategy } from './saml.strategy';
import { EncryptionService } from './../../../../encryption/encryption.service';
import { PassportSamlConfig } from '@node-saml/passport-saml';
import { SSOSamlRequest } from './saml.types';
import { SamlRequestIdCache } from './saml-request-id-cache';
import { SESSION_STORE } from '../../session-store/session-store';
import { AccountLinkingRequiredException } from './../oidc/exceptions/account-linking-required.exception';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';

describe('SSOSamlStrategy', () => {
  const fixture = registerSsosamlStrategyFixture();

  it.each([
    { custom: 'preferred@example.com', email: 'base@example.com' },
    { custom: ['preferred@example.com'], email: 'base@example.com' },
    { custom: 12, emails: ['preferred@example.com'] },
    { attributes: { custom: 'preferred@example.com' } },
    { attributes: { custom: ['preferred@example.com'] } },
  ])('resolves SAML email shapes without losing custom attribute precedence: %j', async (attributes) => {
    const usersService = { findOne: jest.fn().mockResolvedValue({ id: 9, authenticationDetails: [{}] }) };
    const strategy = new SSOSamlStrategy(buildSamlModuleRef({ users: usersService }));
    const request = fixture.buildRequest(10, 'custom');
    request.ssoSamlOptions.samlConfiguration.emailAttributeKeys = ['', 'custom'];
    await expect(
      strategy.validate(request, {
        inResponseTo: SAML_TEST_REQUEST_ID,
        nameID: 'subject',
        ...attributes,
      } as SamlProfile),
    ).rejects.toMatchObject({ email: 'preferred@example.com' });
    expect(usersService.findOne).toHaveBeenLastCalledWith({ email: 'preferred@example.com' });
  });

  it('rejects assertions without any usable email before looking up an account', async () => {
    const usersService = { findOne: jest.fn() };
    const strategy = new SSOSamlStrategy({ get: () => usersService } as unknown as ModuleRef);
    await expect(
      strategy.validate(fixture.buildRequest(10, 'custom'), {
        inResponseTo: SAML_TEST_REQUEST_ID,
        nameID: 'subject',
        emails: [],
        attributes: { custom: 12 },
      } as SamlProfile),
    ).rejects.toThrow('No email found');
    expect(usersService.findOne).not.toHaveBeenCalled();
  });

  it.each(['available', 'missing', 'throws'] as const)(
    'builds per-request passport signing configuration when encryption is %s',
    (availability) => {
      const decrypt = jest.fn((value: string) => {
        expect(value).toBe('ciphertext');
        if (availability === 'throws') throw new Error('key unavailable');
        return 'private-key';
      });
      const store = { putEphemeralState: jest.fn() };
      const moduleRef = {
        get: jest.fn((token: unknown) =>
          token === SESSION_STORE
            ? store
            : token === EncryptionService && availability !== 'missing'
              ? { decrypt }
              : undefined,
        ),
      } as unknown as ModuleRef;
      const strategy = new SSOSamlStrategy(moduleRef);
      const request = fixture.buildRequest(10, 'email');
      Object.assign(request.ssoSamlOptions.samlConfiguration, {
        signRequest: true,
        spSigningKeyEncrypted: 'ciphertext',
        spSigningCertificate: 'SIGNINGCERT',
        audience: 'audience',
      });
      const callback = jest.fn();
      // Exercise the request callback registered with Passport, without sending an IdP request.
      const passport = strategy as unknown as {
        _options: {
          getSamlOptions: (
            req: SSOSamlRequest,
            done: (error: Error | null, config?: PassportSamlConfig) => void,
          ) => void;
        };
      };
      passport._options.getSamlOptions(request, callback);
      expect(callback).toHaveBeenCalledWith(
        null,
        expect.objectContaining({
          issuer: 'https://sp.example.com',
          audience: 'audience',
          callbackUrl: request.ssoSamlOptions.callbackUrl,
          idpCert: '-----BEGIN CERTIFICATE-----\nCERTIFICATE\n-----END CERTIFICATE-----',
          privateKey: availability === 'available' ? 'private-key' : undefined,
          validateInResponseTo: 'always',
          rejectReplayedAssertions: true,
          requestIdExpirationPeriodMs: 10 * 60 * 1000,
          cacheProvider: expect.any(SamlRequestIdCache),
        }),
      );
      const config = callback.mock.calls[0][1] as PassportSamlConfig & { generateUniqueId: () => string };
      // The AuthnRequest gets the ID kept in this browser's sign-in cookie.
      expect(config.generateUniqueId()).toBe(SAML_TEST_REQUEST_ID);
    },
  );

  it('refuses to build sign-in options without the shared session store', () => {
    const strategy = new SSOSamlStrategy({ get: jest.fn(() => undefined) } as unknown as ModuleRef);
    const callback = jest.fn();
    (
      strategy as unknown as {
        _options: { getSamlOptions: (req: SSOSamlRequest, done: (error: Error | null) => void) => void };
      }
    )._options.getSamlOptions(fixture.buildRequest(10, 'email'), callback);
    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('session store') }),
    );
  });

  it('keeps Single Logout options free of the sign-in binding', () => {
    const config = SSOSamlStrategy.buildProviderConfig(
      { get: jest.fn(() => undefined) } as unknown as ModuleRef,
      fixture.buildRequest(10, 'email').ssoSamlOptions,
      { warn: jest.fn(), error: jest.fn() } as never,
    );
    expect(config).not.toHaveProperty('validateInResponseTo');
    expect(config).not.toHaveProperty('cacheProvider');
    expect(config).not.toHaveProperty('generateUniqueId');
  });

  it.each([
    ['answers another request', { inResponseTo: '_other-request' }, SAML_TEST_REQUEST_ID],
    ['answers no request (unsolicited)', {}, SAML_TEST_REQUEST_ID],
    ['arrives without a started sign-in', { inResponseTo: SAML_TEST_REQUEST_ID }, undefined],
  ])('rejects an assertion that %s before any account work', async (_name, answer, requestId) => {
    const usersService = { findOne: jest.fn() };
    const inc = jest.fn();
    const rbac = { syncSsoRoles: jest.fn() };
    const audit = jest.fn();
    const strategy = new SSOSamlStrategy(
      buildSamlModuleRef({
        users: usersService,
        rbac,
        sso: { recordSignInProvisioning: audit },
        metrics: { authSsoLoginFailuresTotal: { inc } },
      }),
    );
    const request = fixture.buildRequest(10, 'email');
    if (!requestId) delete request.ssoSamlOptions.loginState;
    const profile = { nameID: 'subject', email: 'user@example.com', groups: ['admins'], ...answer } as SamlProfile;
    await expect(strategy.validate(request, profile)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(usersService.findOne).not.toHaveBeenCalled();
    expect(rbac.syncSsoRoles).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    expect(request).not.toHaveProperty('ssoSessionContext');
    expect(inc).toHaveBeenCalledTimes(1);
    expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'invalid_assertion' });
  });

  it('uses per-request SAML configuration for parallel validations', async () => {
    const usersService = {
      findOne: jest.fn(),
    };
    usersService.findOne.mockImplementation((query: Record<string, unknown>) => {
      if ('email' in query) {
        return Promise.resolve({
          id: 99,
          authenticationDetails: [{ id: 1 }],
        });
      }
      return Promise.resolve(null);
    });

    const strategy = new SSOSamlStrategy(buildSamlModuleRef({ users: usersService }));

    const requestA = fixture.buildRequest(10, 'emailA');
    const requestB = fixture.buildRequest(20, 'emailB');

    const profileA = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'user-a',
      issuer: 'https://issuer-a.example.com',
      nameIDFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
      nameQualifier: 'idp-a',
      spNameQualifier: 'sp-a',
      sessionIndex: 'first',
      getAssertionXml: () =>
        '<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" IssueInstant="2026-10-08T12:00:00Z"><saml:AuthnStatement SessionIndex="first"/><saml:AuthnStatement SessionIndex="second"/></saml:Assertion>',
      emailA: 'a@example.com',
    } as SamlProfile;
    const profileB = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'user-b',
      issuer: 'https://issuer-b.example.com',
      nameIDFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
      sessionIndex: 'other',
      emailB: 'b@example.com',
    } as SamlProfile;

    const [resultA, resultB] = await Promise.allSettled([
      strategy.validate(requestA, profileA),
      strategy.validate(requestB, profileB),
    ]);

    expect(resultA.status).toBe('rejected');
    expect(resultB.status).toBe('rejected');

    const errorA = (resultA as PromiseRejectedResult).reason as AccountLinkingRequiredException;
    const errorB = (resultB as PromiseRejectedResult).reason as AccountLinkingRequiredException;

    expect(errorA).toBeInstanceOf(AccountLinkingRequiredException);
    expect(errorA.providerId).toBe(10);
    expect(errorA.email).toBe('a@example.com');

    expect(errorB).toBeInstanceOf(AccountLinkingRequiredException);
    expect(errorB.providerId).toBe(20);
    expect(errorB.email).toBe('b@example.com');
    expect(requestA).toHaveProperty('ssoSessionContext', {
      protocol: 'SAML',
      providerIssuedAt: Date.parse('2026-10-08T12:00:00Z'),
      providerId: 10,
      issuer: profileA.issuer,
      nameID: 'user-a',
      nameIDFormat: profileA.nameIDFormat,
      nameQualifier: 'idp-a',
      spNameQualifier: 'sp-a',
      sessionIndexes: ['first', 'second'],
    });
    expect(requestB).toHaveProperty('ssoSessionContext', {
      protocol: 'SAML',
      providerId: 20,
      issuer: profileB.issuer,
      nameID: 'user-b',
      nameIDFormat: profileB.nameIDFormat,
      sessionIndexes: ['other'],
    });
  });

  it('normalizes SAML display names for new users', async () => {
    const usersService = {
      findOne: jest.fn(async () => null),
      buildUsernameFromSSOClaim: jest.fn(() => 'name.surname'),
      createOne: jest.fn(
        async ({ username, email, externalIdentifier }) =>
          ({
            id: 101,
            username,
            email,
            externalIdentifier,
          }) as unknown as { id: number; username: string; email: string; externalIdentifier: string },
      ),
    };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(null), addAuthenticationDetails: jest.fn() };

    const strategy = new SSOSamlStrategy(buildSamlModuleRef({ users: usersService, auth }));
    const request = fixture.buildRequest(30, 'email');
    const profile = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'user-1',
      issuer: 'https://issuer.example.com',
      nameIDFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
      email: 'user@example.com',
      displayName: 'Name Surname',
    } as SamlProfile;

    const user = await strategy.validate(request, profile);

    expect(usersService.buildUsernameFromSSOClaim).toHaveBeenCalledWith('Name Surname', 'user@example.com');
    expect(usersService.createOne).toHaveBeenCalledWith(
      expect.objectContaining({
        username: 'name.surname',
        email: 'user@example.com',
        externalIdentifier: null,
        isEmailVerified: true,
      }),
      expect.anything(),
    );
    expect(auth.addAuthenticationDetails).toHaveBeenCalledWith(
      101,
      { type: 'sso', details: { providerId: 30, providerType: SSOProviderType.SAML, subject: 'user-1' } },
      expect.anything(),
    );
    expect(user.username).toBe('name.surname');
  });

  it('audits successful SAML user creation and the committed role delta', async () => {
    const usersService = {
      findOne: jest.fn().mockResolvedValue(null),
      buildUsernameFromSSOClaim: jest.fn((value: string) => value),
      createOne: jest.fn().mockResolvedValue({ id: 101, username: 'User', email: 'user@example.com' }),
    };
    const rbacService = {
      syncSsoRoles: jest.fn().mockResolvedValue({ added: ['user-manager'], removed: [], updated: [] }),
    };
    const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
    const provider = {
      id: 30,
      name: 'Workforce',
      type: SSOProviderType.SAML,
      samlConfiguration: {
        entryPoint: 'https://idp.example.com/sso',
        issuer: 'https://app.example.com',
        audience: null,
        signRequest: false,
        wantAssertionsSigned: false,
        wantAuthnResponseSigned: true,
        forceAuthn: false,
        emailAttributeKeys: ['email'],
        roleMappings: { 'user-manager': ['admins'] },
      },
    } as unknown as SsoProviderRecord;
    const moduleRef = buildSamlModuleRef({
      users: usersService,
      rbac: rbacService,
      sso: { getProviderByTypeAndIdWithConfiguration: jest.fn().mockResolvedValue(provider) },
      audit,
    });
    const strategy = new SSOSamlStrategy(moduleRef);
    const request = fixture.buildRequest(30, 'email');
    request.ssoSamlOptions.samlConfiguration.roleMappings = { 'user-manager': ['admins'] };

    await strategy.validate(request, {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'subject',
      email: 'user@example.com',
      groups: ['admins'],
    } as SamlProfile);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'sso',
        action: 'sso.provisioning.user_created',
        subject: { type: 'user', id: 101 },
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'sso',
        action: 'sso.provisioning.permissions_synced',
        details: expect.objectContaining({
          changes: JSON.stringify({ added: ['user-manager'], removed: [], updated: [] }),
        }),
      }),
    );
  });

  it('records a created user even when a later role sync fails', async () => {
    const usersService = {
      findOne: jest.fn().mockResolvedValue(null),
      buildUsernameFromSSOClaim: jest.fn((value: string) => value),
      createOne: jest.fn().mockResolvedValue({ id: 101, username: 'User', email: 'user@example.com' }),
    };
    const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
    const provider = {
      id: 30,
      name: 'Workforce',
      type: SSOProviderType.SAML,
      samlConfiguration: {
        entryPoint: 'https://idp.example.com/sso',
        issuer: 'https://app.example.com',
        audience: null,
        signRequest: false,
        wantAssertionsSigned: false,
        wantAuthnResponseSigned: true,
        forceAuthn: false,
        emailAttributeKeys: ['email'],
        roleMappings: { 'user-manager': ['admins'] },
      },
    } as unknown as SsoProviderRecord;
    const moduleRef = buildSamlModuleRef({
      users: usersService,
      rbac: { syncSsoRoles: jest.fn().mockRejectedValue(new Error('role write failed')) },
      sso: { getProviderByTypeAndIdWithConfiguration: jest.fn().mockResolvedValue(provider) },
      audit,
    });
    const strategy = new SSOSamlStrategy(moduleRef);
    const request = fixture.buildRequest(30, 'email');
    request.ssoSamlOptions.samlConfiguration.roleMappings = { 'user-manager': ['admins'] };

    await expect(
      strategy.validate(request, {
        inResponseTo: SAML_TEST_REQUEST_ID,
        nameID: 'subject',
        email: 'user@example.com',
        groups: ['admins'],
      } as SamlProfile),
    ).rejects.toThrow('role write failed');

    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'sso',
        action: 'sso.provisioning.user_created',
        subject: { type: 'user', id: 101 },
      }),
    );
  });

  it('does not sync roles when profile has no role/group attributes (only email, name, etc.)', async () => {
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };
    const usersService = { findOne: jest.fn().mockResolvedValue({ id: 44 }), updateOne: jest.fn() };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(44), addAuthenticationDetails: jest.fn() };
    const moduleRef = buildSamlModuleRef({ users: usersService, auth, rbac: rbacService });

    const strategy = new SSOSamlStrategy(moduleRef);
    const request = fixture.buildRequest(30, 'email');
    request.ssoSamlOptions.samlConfiguration.roleMappings = { 'user-manager': ['attraccess_admin'] };

    const profile = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'saml-user',
      email: 'user@example.com',
      // attributes contains only non-role fields — the old bug would have treated email/displayName as role names
      attributes: { email: 'user@example.com', displayName: 'Test User' },
    } as SamlProfile;

    await strategy.validate(request, profile);

    expect(rbacService.syncSsoRoles).not.toHaveBeenCalled();
  });

  it('syncs RBAC roles from Azure AD URI-style group claims and memberOf', async () => {
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };
    const usersService = { findOne: jest.fn().mockResolvedValue({ id: 55 }), updateOne: jest.fn() };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(55), addAuthenticationDetails: jest.fn() };
    const moduleRef = buildSamlModuleRef({ users: usersService, auth, rbac: rbacService });

    const strategy = new SSOSamlStrategy(moduleRef);
    const request = fixture.buildRequest(40, 'email');
    request.ssoSamlOptions.samlConfiguration.roleMappings = {
      'user-manager': ['attraccess_admin'],
    };

    const profile = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'ad-user',
      email: 'aduser@corp.example.com',
      attributes: {
        // Azure AD URI-style group claim — should be matched
        'http://schemas.microsoft.com/ws/2008/06/identity/claims/groups': ['attraccess_admin'],
      },
    } as SamlProfile;

    await strategy.validate(request, profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(
      55,
      expect.arrayContaining([expect.objectContaining({ roleKey: 'user-manager' })]),
      SSOProviderType.SAML,
      40,
    );
  });

  it('syncs RBAC roles from SAML role attributes', async () => {
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const usersService = { findOne: jest.fn().mockResolvedValue({ id: 44 }), updateOne: jest.fn() };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(44), addAuthenticationDetails: jest.fn() };
    const moduleRef = buildSamlModuleRef({ users: usersService, auth, rbac: rbacService });

    const strategy = new SSOSamlStrategy(moduleRef);
    const request = fixture.buildRequest(30, 'email');
    request.ssoSamlOptions.samlConfiguration.roleMappings = {
      'user-manager': ['attraccess_admin'],
      'billing-manager': ['billing-role'],
    };

    const profile = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'saml-user',
      email: 'user@example.com',
      attributes: {
        roles: ['attraccess_admin', 'billing-role'],
      },
    } as SamlProfile;

    await strategy.validate(request, profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(
      44,
      expect.arrayContaining([
        expect.objectContaining({ roleKey: 'user-manager' }),
        expect.objectContaining({ roleKey: 'billing-manager' }),
      ]),
      SSOProviderType.SAML,
      30,
    );
  });

  it('revokes provider roles when a role attribute is present but empty', async () => {
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const usersService = { findOne: jest.fn().mockResolvedValue({ id: 44 }), updateOne: jest.fn() };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(44), addAuthenticationDetails: jest.fn() };
    const moduleRef = buildSamlModuleRef({ users: usersService, auth, rbac: rbacService });

    const strategy = new SSOSamlStrategy(moduleRef);
    const request = fixture.buildRequest(30, 'email');
    request.ssoSamlOptions.samlConfiguration.roleMappings = { 'user-manager': ['attraccess_admin'] };

    const profile = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'saml-user',
      email: 'user@example.com',
      // roles attribute present but empty → authoritative, revoke this provider's SSO roles
      attributes: { roles: [] },
    } as SamlProfile;

    await strategy.validate(request, profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(44, [], SSOProviderType.SAML, 30);
  });

  describe('configured roleAttributeKeys', () => {
    async function syncWith(roleAttributeKeys: string[] | null, attributes: Record<string, unknown>) {
      const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };
      const usersService = { findOne: jest.fn().mockResolvedValue({ id: 44 }), updateOne: jest.fn() };
      const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(44), addAuthenticationDetails: jest.fn() };
      const moduleRef = buildSamlModuleRef({ users: usersService, auth, rbac: rbacService });
      const strategy = new SSOSamlStrategy(moduleRef);
      const request = fixture.buildRequest(30, 'email');
      request.ssoSamlOptions.samlConfiguration.roleMappings = { 'user-manager': ['admins'] };
      request.ssoSamlOptions.samlConfiguration.roleAttributeKeys = roleAttributeKeys;
      await strategy.validate(request, {
        inResponseTo: SAML_TEST_REQUEST_ID,
        nameID: 'saml-user',
        email: 'user@example.com',
        attributes,
      } as SamlProfile);
      return rbacService.syncSsoRoles;
    }

    it('reads roles from a configured key, case-insensitively', async () => {
      const sync = await syncWith(['Custom-Roles'], { 'custom-roles': ['admins'] });
      expect(sync).toHaveBeenCalledWith(
        44,
        [expect.objectContaining({ roleKey: 'user-manager' })],
        SSOProviderType.SAML,
        30,
      );
    });

    it('ignores the default attributes once keys are configured and revokes roles that only came from them', async () => {
      const sync = await syncWith(['custom-roles'], { groups: ['admins'], 'custom-roles': ['other'] });
      expect(sync).toHaveBeenCalledWith(44, [], SSOProviderType.SAML, 30);
    });

    it('keeps roles when no configured key is present, even if default attributes are', async () => {
      const sync = await syncWith(['custom-roles'], { groups: ['admins'] });
      expect(sync).not.toHaveBeenCalled();
    });

    it.each([
      'http://schemas.microsoft.com/ws/2008/06/identity/claims/groups',
      'http://schemas.microsoft.com/ws/2008/06/identity/claims/role',
      'http://schemas.xmlsoap.org/claims/group',
    ])('reads the default ADFS attribute %s when no keys are configured', async (key) => {
      const sync = await syncWith(null, { [key]: ['admins'] });
      expect(sync).toHaveBeenCalledWith(
        44,
        [expect.objectContaining({ roleKey: 'user-manager' })],
        SSOProviderType.SAML,
        30,
      );
    });

    it.each([[null], [[]]])('falls back to the defaults when roleAttributeKeys is %j', async (keys) => {
      const sync = await syncWith(keys as string[] | null, { groups: ['admins'] });
      expect(sync).toHaveBeenCalledWith(
        44,
        [expect.objectContaining({ roleKey: 'user-manager' })],
        SSOProviderType.SAML,
        30,
      );
    });
  });

  it('revokes previously granted SSO roles after the mapping has been cleared', async () => {
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const usersService = { findOne: jest.fn().mockResolvedValue({ id: 45 }), updateOne: jest.fn() };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(45), addAuthenticationDetails: jest.fn() };
    const moduleRef = buildSamlModuleRef({ users: usersService, auth, rbac: rbacService });

    const strategy = new SSOSamlStrategy(moduleRef);
    const request = fixture.buildRequest(31, 'email');
    // Admin emptied the mapping table → stored config is {} — sync must still run so roles
    // granted under the old mapping get revoked at next login.
    request.ssoSamlOptions.samlConfiguration.roleMappings = {};

    const profile = {
      inResponseTo: SAML_TEST_REQUEST_ID,
      nameID: 'saml-user',
      email: 'user@example.com',
      attributes: { roles: ['attraccess_admin'] },
    } as SamlProfile;

    await strategy.validate(request, profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(45, [], SSOProviderType.SAML, 31);
  });
  describe('validation failures', () => {
    const metricsFor = (usersService: unknown) => {
      const inc = jest.fn();
      const moduleRef = buildSamlModuleRef({
        users: usersService,
        metrics: { authSsoLoginFailuresTotal: { inc } },
      });
      return { inc, strategy: new SSOSamlStrategy(moduleRef) };
    };

    it('rejects requests without SAML configuration and records an invalid assertion', async () => {
      const { inc, strategy } = metricsFor({ findOne: jest.fn() });
      await expect(
        strategy.validate(
          {} as SSOSamlRequest,
          { inResponseTo: SAML_TEST_REQUEST_ID, nameID: 'subject' } as SamlProfile,
        ),
      ).rejects.toThrow(new BadRequestException('Missing SAML configuration'));
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'invalid_assertion' });
    });

    it('rejects assertions without a NameID before storing session evidence', async () => {
      const usersService = { findOne: jest.fn() };
      const { inc, strategy } = metricsFor(usersService);
      const request = fixture.buildRequest(10, 'email');
      await expect(
        strategy.validate(request, {
          inResponseTo: SAML_TEST_REQUEST_ID,
          nameID: 42,
          email: 'a@example.com',
        } as SamlProfile),
      ).rejects.toThrow(new BadRequestException('No NameID found in SAML assertion'));
      expect(request).not.toHaveProperty('ssoSessionContext');
      expect(usersService.findOne).not.toHaveBeenCalled();
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'invalid_assertion' });
    });

    it('rejects with Unauthorized when the new user cannot be created', async () => {
      const usersService = {
        findOne: jest.fn().mockRejectedValue(new Error('lookup failed')),
        buildUsernameFromSSOClaim: jest.fn(() => 'user'),
        createOne: jest.fn().mockRejectedValue(new Error('duplicate username')),
      };
      const { inc, strategy } = metricsFor(usersService);
      await expect(
        strategy.validate(fixture.buildRequest(10, 'email'), {
          inResponseTo: SAML_TEST_REQUEST_ID,
          nameID: 'subject',
          email: 'user@example.com',
        } as SamlProfile),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(usersService.findOne).toHaveBeenCalledTimes(1);
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'invalid_assertion' });
    });

    it('keeps rejecting when the failure metric cannot be resolved', async () => {
      const strategy = new SSOSamlStrategy({
        get: jest.fn(() => {
          throw new Error('metrics unavailable');
        }),
      } as unknown as ModuleRef);
      await expect(
        strategy.validate(
          {} as SSOSamlRequest,
          { inResponseTo: SAML_TEST_REQUEST_ID, nameID: 'subject' } as SamlProfile,
        ),
      ).rejects.toThrow('Missing SAML configuration');
    });
  });
});
