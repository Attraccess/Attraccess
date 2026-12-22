import { ModuleRef } from '@nestjs/core';
import { OidcCookieStateStore } from './oidc-cookie-state-store';
import { registerSsooidcstrategyClaimPathResolutionFixture } from './oidc.strategy.ssooidcstrategy-claim-path-resolution.test-fixture';
import { Profile, Strategy } from 'passport-openidconnect';
import type {
  AuthenticatedSessionUser,
  SsoOidcConfigurationRecord,
  SsoProviderRecord,
} from '@attraccess/application-models';
import { AuthenticationType, SSOProviderType } from '@attraccess/application-models';
import { markSsoIdentityCheck, type PendingSsoIdentityCheck } from '../../identity-check/sso-identity-check-request';
import { SSOOIDCStrategy, SSO_OIDC_CALLBACK_URL_REQUEST_KEY } from './oidc.strategy';

describe('SSOOIDCStrategy - claim path resolution', () => {
  const fixture = registerSsooidcstrategyClaimPathResolutionFixture();

  it('rejects missing subject or email before account creation and handles an unsuccessful create', async () => {
    const users = {
      findOne: jest.fn().mockResolvedValue(null),
      createOne: jest.fn().mockResolvedValue(null),
      buildUsernameFromSSOClaim: jest.fn((value) => value),
    };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(null), addAuthenticationDetails: jest.fn() };
    const strategy = fixture.createStrategy({}, users, auth);
    await expect(strategy.validateProfile('issuer', {} as Profile)).rejects.toThrow('No user ID');
    await expect(strategy.validateProfile('issuer', { id: 'subject' } as Profile)).rejects.toThrow('No email');
    expect(users.createOne).not.toHaveBeenCalled();
    await expect(
      strategy.validateProfile('issuer', { id: 'subject', emails: [{ value: 'user@example.com' }] } as Profile),
    ).rejects.toThrow('Unauthorized');
    expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
  });

  it('maps role strings, arrays and object-valued claims while ignoring non-string entries', async () => {
    const user = { id: 7 } as AuthenticatedSessionUser;
    const users = { findOne: jest.fn().mockResolvedValue(user) };
    const auth = { findUserIdBySSO: jest.fn().mockResolvedValue(7) };
    const rbac = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };
    const strategy = fixture.createStrategy(
      {
        roleMappings: { operator: ['staff'], supervisor: ['leads'], member: ['members'] },
        emailClaimPaths: ['missing.path'],
      },
      users,
      auth,
      rbac,
    );
    await strategy.validateProfile('issuer', {
      id: 'subject',
      emails: [{ value: 'user@example.com' }],
      _json: {
        roles: { direct: 'staff', nested: ['leads', 4], ignored: 99 },
        groups: 'members',
        permissions: ['staff', null],
      },
    } as unknown as Profile);
    expect(rbac.syncSsoRoles).toHaveBeenCalledWith(
      7,
      expect.arrayContaining([
        expect.objectContaining({ roleKey: 'operator' }),
        expect.objectContaining({ roleKey: 'supervisor' }),
        expect.objectContaining({ roleKey: 'member' }),
      ]),
      SSOProviderType.OIDC,
      1,
    );
  });

  it('resolves username using configured usernameClaimPaths', async () => {
    const usersService = {
      findOne: jest.fn(async () => null),
      updateOne: jest.fn(),
      buildUsernameFromSSOClaim: jest.fn((raw: string) => raw),
      createOne: jest.fn(
        async ({ username, email, externalIdentifier }) =>
          ({
            id: 123,
            username,
            email,
            externalIdentifier,
          }) as unknown as AuthenticatedSessionUser,
      ),
    };

    const authService = {
      findUserIdBySSO: jest.fn(async () => null),
      addAuthenticationDetails: jest.fn(),
    };

    const strategy = fixture.createStrategy(
      {
        usernameClaimPaths: ['customUser'],
      },
      usersService,
      authService,
    );

    const profile = {
      id: 'ext-1',
      emails: [{ value: 'user@example.com' }],
      _json: { customUser: 'preferred.user' },
    } as unknown as Profile;

    const user = await strategy.validateProfile('https://issuer', profile);
    expect(user.username).toBe('preferred.user');
    expect(user.email).toBe('user@example.com');
    expect(usersService.createOne).toHaveBeenCalled();
    expect(authService.addAuthenticationDetails).toHaveBeenCalledWith(
      123,
      {
        type: AuthenticationType.SSO,
        details: { providerId: 1, providerType: SSOProviderType.OIDC, subject: 'ext-1' },
      },
      expect.anything(),
    );
  });

  describe('names', () => {
    const namedSetup = (config: Partial<SsoOidcConfigurationRecord>) => {
      const usersService = {
        findOne: jest.fn(async () => null),
        updateOne: jest.fn(),
        buildUsernameFromSSOClaim: jest.fn((raw: string) => raw),
        createOne: jest.fn(async () => ({ id: 123, username: 'ada' }) as unknown as AuthenticatedSessionUser),
      };
      const authService = { findUserIdBySSO: jest.fn(async () => null), addAuthenticationDetails: jest.fn() };
      return { usersService, strategy: fixture.createStrategy(config, usersService, authService) };
    };

    it('creates the account with given_name and family_name by default', async () => {
      const { usersService, strategy } = namedSetup({});
      await strategy.validateProfile('https://issuer', {
        id: 'ext-1',
        emails: [{ value: 'ada@example.com' }],
        _json: { given_name: 'Ada', family_name: 'Lovelace' },
      } as unknown as Profile);
      expect(usersService.createOne).toHaveBeenCalledWith(
        expect.objectContaining({ firstName: 'Ada', lastName: 'Lovelace' }),
        expect.anything(),
      );
    });

    it('reads the configured claim paths instead of the defaults', async () => {
      const { usersService, strategy } = namedSetup({
        firstNameClaimPath: 'person.first',
        lastNameClaimPath: 'person.last',
      });
      await strategy.validateProfile('https://issuer', {
        id: 'ext-1',
        emails: [{ value: 'ada@example.com' }],
        _json: { given_name: 'Default', person: { first: 'Ada', last: 'Lovelace' } },
      } as unknown as Profile);
      expect(usersService.createOne).toHaveBeenCalledWith(
        expect.objectContaining({ firstName: 'Ada', lastName: 'Lovelace' }),
        expect.anything(),
      );
    });
  });

  it('resolves email using configured emailClaimPaths', async () => {
    const usersService = {
      findOne: jest.fn(async () => null),
      updateOne: jest.fn(),
      buildUsernameFromSSOClaim: jest.fn((raw: string) => raw),
      createOne: jest.fn(
        async ({ username, email, externalIdentifier }) =>
          ({
            id: 123,
            username,
            email,
            externalIdentifier,
          }) as unknown as AuthenticatedSessionUser,
      ),
    };

    const authService = {
      findUserIdBySSO: jest.fn(async () => null),
      addAuthenticationDetails: jest.fn(),
    };

    const strategy = fixture.createStrategy(
      {
        emailClaimPaths: ['mail'],
      },
      usersService,
      authService,
    );

    const profile = {
      id: 'ext-2',
      _json: { mail: 'jsonmail@example.com' },
    } as unknown as Profile;

    const user = await strategy.validateProfile('https://issuer', profile);
    expect(user.email).toBe('jsonmail@example.com');
    expect(usersService.createOne).toHaveBeenCalled();
  });

  it('audits successful OIDC user creation and the committed role delta', async () => {
    const usersService = {
      findOne: jest.fn().mockResolvedValue(null),
      buildUsernameFromSSOClaim: jest.fn((value: string) => value),
      createOne: jest.fn().mockResolvedValue({ id: 123, username: 'user', email: 'user@example.com' }),
    };
    const authService = { findUserIdBySSO: jest.fn().mockResolvedValue(null), addAuthenticationDetails: jest.fn() };
    const rbacService = {
      syncSsoRoles: jest.fn().mockResolvedValue({ added: ['user-manager'], removed: [], updated: [] }),
    };
    const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
    const provider = {
      id: 1,
      name: 'Workforce',
      type: SSOProviderType.OIDC,
      oidcConfiguration: {
        issuer: 'https://issuer',
        authorizationURL: 'https://issuer/auth',
        tokenURL: 'https://issuer/token',
        userInfoURL: 'https://issuer/userinfo',
        clientId: 'client',
        scopes: null,
        usernameClaimPaths: null,
        emailClaimPaths: null,
        roleMappings: { 'user-manager': ['admins'] },
      },
    } as SsoProviderRecord;
    const strategy = fixture.createStrategy(
      { roleMappings: { 'user-manager': ['admins'] } },
      usersService,
      authService,
      rbacService,
      { getProviderByTypeAndIdWithConfiguration: jest.fn().mockResolvedValue(provider) },
      audit,
    );

    await strategy.validateProfile('https://issuer', {
      id: 'subject',
      emails: [{ value: 'user@example.com' }],
      _json: { groups: ['admins'] },
    } as unknown as Profile);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'sso',
        action: 'sso.provisioning.user_created',
        subject: { type: 'user', id: 123 },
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
      createOne: jest.fn().mockResolvedValue({ id: 123, username: 'user', email: 'user@example.com' }),
    };
    const authService = { findUserIdBySSO: jest.fn().mockResolvedValue(null), addAuthenticationDetails: jest.fn() };
    const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
    const provider = {
      id: 1,
      name: 'Workforce',
      type: SSOProviderType.OIDC,
      oidcConfiguration: {
        issuer: 'https://issuer',
        authorizationURL: 'https://issuer/auth',
        tokenURL: 'https://issuer/token',
        userInfoURL: 'https://issuer/userinfo',
        clientId: 'client',
        scopes: null,
        usernameClaimPaths: null,
        emailClaimPaths: null,
        roleMappings: { 'user-manager': ['admins'] },
      },
    } as SsoProviderRecord;
    const strategy = fixture.createStrategy(
      { roleMappings: { 'user-manager': ['admins'] } },
      usersService,
      authService,
      { syncSsoRoles: jest.fn().mockRejectedValue(new Error('role write failed')) },
      { getProviderByTypeAndIdWithConfiguration: jest.fn().mockResolvedValue(provider) },
      audit,
    );

    await expect(
      strategy.validateProfile('https://issuer', {
        id: 'subject',
        emails: [{ value: 'user@example.com' }],
        _json: { groups: ['admins'] },
      } as unknown as Profile),
    ).rejects.toThrow('role write failed');

    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'sso',
        action: 'sso.provisioning.user_created',
        subject: { type: 'user', id: 123 },
      }),
    );
  });

  it('does not audit a user creation when the binding fails and the transaction rolls back', async () => {
    const usersService = {
      findOne: jest.fn().mockResolvedValue(null),
      buildUsernameFromSSOClaim: jest.fn((value: string) => value),
      createOne: jest.fn().mockResolvedValue({ id: 123, username: 'user', email: 'user@example.com' }),
      deleteOne: jest.fn().mockResolvedValue(undefined),
    };
    const authService = {
      findUserIdBySSO: jest.fn().mockResolvedValue(null),
      addAuthenticationDetails: jest.fn().mockRejectedValue(new Error('binding failed')),
    };
    const audit = { record: jest.fn() };
    const provider = {
      id: 1,
      name: 'Workforce',
      type: SSOProviderType.OIDC,
      oidcConfiguration: {
        issuer: 'https://issuer',
        authorizationURL: 'https://issuer/auth',
        tokenURL: 'https://issuer/token',
        userInfoURL: 'https://issuer/userinfo',
        clientId: 'client',
        scopes: null,
        usernameClaimPaths: null,
        emailClaimPaths: null,
        roleMappings: null,
      },
    } as SsoProviderRecord;
    const strategy = fixture.createStrategy(
      {},
      usersService,
      authService,
      undefined,
      { getProviderByTypeAndIdWithConfiguration: jest.fn().mockResolvedValue(provider) },
      audit,
    );

    await expect(
      strategy.validateProfile('https://issuer', {
        id: 'subject',
        emails: [{ value: 'user@example.com' }],
      } as unknown as Profile),
    ).rejects.toThrow('binding failed');

    expect(usersService.deleteOne).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('normalizes SSO usernames before user creation', async () => {
    const usersService = {
      findOne: jest.fn(async () => null),
      updateOne: jest.fn(),
      buildUsernameFromSSOClaim: jest.fn(() => 'name.surname'),
      createOne: jest.fn(
        async ({ username, email, externalIdentifier }) =>
          ({
            id: 123,
            username,
            email,
            externalIdentifier,
          }) as unknown as AuthenticatedSessionUser,
      ),
    };

    const authService = {
      findUserIdBySSO: jest.fn(async () => null),
      addAuthenticationDetails: jest.fn(),
    };

    const strategy = fixture.createStrategy(
      {
        usernameClaimPaths: ['customUser'],
      },
      usersService,
      authService,
    );

    const profile = {
      id: 'ext-3',
      emails: [{ value: 'user@example.com' }],
      _json: { customUser: 'Name Surname' },
    } as unknown as Profile;

    const user = await strategy.validateProfile('https://issuer', profile);
    expect(usersService.buildUsernameFromSSOClaim).toHaveBeenCalledWith('Name Surname', 'user@example.com');
    expect(user.username).toBe('name.surname');
    expect(usersService.createOne).toHaveBeenCalledWith(
      expect.objectContaining({
        username: 'name.surname',
        email: 'user@example.com',
      }),
      expect.anything(),
    );
  });

  it('syncs with zero assignments when no roleMappings configured (no-op for fresh providers)', async () => {
    const existingUser = { id: 222, username: 'existing', email: 'existing@example.com' } as AuthenticatedSessionUser;

    const usersService = {
      findOne: jest.fn(async () => existingUser),
      updateOne: jest.fn(),
      createOne: jest.fn(),
    };

    const authService = {
      findUserIdBySSO: jest.fn(async () => existingUser.id),
      addAuthenticationDetails: jest.fn(),
    };

    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const strategy = fixture.createStrategy({}, usersService, authService, rbacService);

    const profile = {
      id: 'ext-roles',
      emails: [{ value: 'existing@example.com' }],
      _json: { roles: ['some-role'] },
    } as unknown as Profile;

    await strategy.validateProfile('https://issuer', profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(existingUser.id, [], SSOProviderType.OIDC, 1);
  });

  it('revokes previously granted SSO roles after the mapping has been cleared', async () => {
    const existingUser = { id: 223, username: 'existing', email: 'existing@example.com' } as AuthenticatedSessionUser;

    const usersService = {
      findOne: jest.fn(async () => existingUser),
      updateOne: jest.fn(),
      createOne: jest.fn(),
    };

    const authService = {
      findUserIdBySSO: jest.fn(async () => existingUser.id),
      addAuthenticationDetails: jest.fn(),
    };

    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    // Admin emptied the mapping table → stored config is {} — sync must still run so roles
    // granted under the old mapping get revoked at next login.
    const strategy = fixture.createStrategy(
      { roleMappings: {} } as Partial<SsoOidcConfigurationRecord>,
      usersService,
      authService,
      rbacService,
    );

    const profile = {
      id: 'ext-cleared',
      emails: [{ value: 'existing@example.com' }],
      _json: { roles: ['attraccess_admin'] },
    } as unknown as Profile;

    await strategy.validateProfile('https://issuer', profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(existingUser.id, [], SSOProviderType.OIDC, 1);
  });

  it('honors configured permission mappings and revokes absent roles', async () => {
    const existingUser = { id: 333, username: 'existing', email: 'existing@example.com' } as AuthenticatedSessionUser;

    const usersService = {
      findOne: jest.fn(async () => existingUser),
      updateOne: jest.fn(),
      createOne: jest.fn(),
    };

    const authService = {
      findUserIdBySSO: jest.fn(async () => existingUser.id),
      addAuthenticationDetails: jest.fn(),
    };

    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const strategy = fixture.createStrategy(
      {
        roleMappings: { 'user-manager': ['attraccess_admin'] },
      } as Partial<SsoOidcConfigurationRecord>,
      usersService,
      authService,
      rbacService,
    );

    const profile = {
      id: 'ext-mapping',
      emails: [{ value: 'existing@example.com' }],
      _json: { roles: ['other-role'] }, // 'other-role' not in mapping → no roles granted
    } as unknown as Profile;

    await strategy.validateProfile('https://issuer', profile);

    // syncSsoRoles called with empty set; existing SSO roles will be revoked
    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(existingUser.id, [], SSOProviderType.OIDC, 1);
  });

  it('passes the external claim value that granted each role to the sync', async () => {
    const existingUser = { id: 334, username: 'existing', email: 'existing@example.com' } as AuthenticatedSessionUser;

    const usersService = { findOne: jest.fn(async () => existingUser), updateOne: jest.fn(), createOne: jest.fn() };
    const authService = { findUserIdBySSO: jest.fn(async () => existingUser.id), addAuthenticationDetails: jest.fn() };
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const strategy = fixture.createStrategy(
      { roleMappings: { 'user-manager': ['attraccess_admin'] } } as Partial<SsoOidcConfigurationRecord>,
      usersService,
      authService,
      rbacService,
    );

    const profile = {
      id: 'ext-external-value',
      emails: [{ value: 'existing@example.com' }],
      _json: { groups: ['Attraccess Admin'] }, // matches 'attraccess_admin' after normalization
    } as unknown as Profile;

    await strategy.validateProfile('https://issuer', profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(
      existingUser.id,
      [{ roleKey: 'user-manager', externalValue: 'Attraccess Admin' }],
      SSOProviderType.OIDC,
      1,
    );
  });

  it('revokes provider roles when the token contains an explicitly empty role claim', async () => {
    const existingUser = { id: 335, username: 'existing', email: 'existing@example.com' } as AuthenticatedSessionUser;

    const usersService = { findOne: jest.fn(async () => existingUser), updateOne: jest.fn(), createOne: jest.fn() };
    const authService = { findUserIdBySSO: jest.fn(async () => existingUser.id), addAuthenticationDetails: jest.fn() };
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const strategy = fixture.createStrategy(
      { roleMappings: { 'user-manager': ['attraccess_admin'] } } as Partial<SsoOidcConfigurationRecord>,
      usersService,
      authService,
      rbacService,
    );

    const profile = {
      id: 'ext-empty-groups',
      emails: [{ value: 'existing@example.com' }],
      _json: { groups: [] }, // claim key present but empty → authoritative, revoke
    } as unknown as Profile;

    await strategy.validateProfile('https://issuer', profile);

    expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(existingUser.id, [], SSOProviderType.OIDC, 1);
  });

  it('does not sync when the token contains no role/group claims at all', async () => {
    const existingUser = { id: 336, username: 'existing', email: 'existing@example.com' } as AuthenticatedSessionUser;

    const usersService = { findOne: jest.fn(async () => existingUser), updateOne: jest.fn(), createOne: jest.fn() };
    const authService = { findUserIdBySSO: jest.fn(async () => existingUser.id), addAuthenticationDetails: jest.fn() };
    const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };

    const strategy = fixture.createStrategy(
      { roleMappings: { 'user-manager': ['attraccess_admin'] } } as Partial<SsoOidcConfigurationRecord>,
      usersService,
      authService,
      rbacService,
    );

    const profile = {
      id: 'ext-no-claims',
      emails: [{ value: 'existing@example.com' }],
      _json: { email: 'existing@example.com' }, // no roles/groups keys → missing scope, do not revoke
    } as unknown as Profile;

    await strategy.validateProfile('https://issuer', profile);

    expect(rbacService.syncSsoRoles).not.toHaveBeenCalled();
  });

  describe('configured roleClaimPaths', () => {
    async function syncWith(config: Partial<SsoOidcConfigurationRecord>, claims: Record<string, unknown>) {
      const existingUser = { id: 337, username: 'existing', email: 'existing@example.com' } as AuthenticatedSessionUser;
      const usersService = { findOne: jest.fn(async () => existingUser), updateOne: jest.fn(), createOne: jest.fn() };
      const authService = {
        findUserIdBySSO: jest.fn(async () => existingUser.id),
        addAuthenticationDetails: jest.fn(),
      };
      const rbacService = { syncSsoRoles: jest.fn().mockResolvedValue(undefined) };
      const strategy = fixture.createStrategy(
        { roleMappings: { 'user-manager': ['admins'] }, ...config } as Partial<SsoOidcConfigurationRecord>,
        usersService,
        authService,
        rbacService,
      );
      const profile = {
        id: 'ext-custom-paths',
        emails: [{ value: 'existing@example.com' }],
        _json: claims,
      } as unknown as Profile;
      await strategy.validateProfile('https://issuer', profile);
      return rbacService.syncSsoRoles;
    }

    it('reads roles from a custom nested path', async () => {
      const sync = await syncWith(
        { roleClaimPaths: ['custom.access.roles'] },
        { custom: { access: { roles: ['admins'] } } },
      );
      expect(sync).toHaveBeenCalledWith(
        337,
        [expect.objectContaining({ roleKey: 'user-manager' })],
        SSOProviderType.OIDC,
        1,
      );
    });

    it('ignores the default locations once paths are configured and revokes roles that only came from them', async () => {
      const sync = await syncWith(
        { roleClaimPaths: ['custom.roles'] },
        { groups: ['admins'], custom: { roles: ['other'] } },
      );
      expect(sync).toHaveBeenCalledWith(337, [], SSOProviderType.OIDC, 1);
    });

    it('keeps roles when none of the configured paths is present, even if default locations are', async () => {
      const sync = await syncWith({ roleClaimPaths: ['custom.roles'] }, { groups: ['admins'] });
      expect(sync).not.toHaveBeenCalled();
    });

    it('revokes when a configured path is present but empty', async () => {
      const sync = await syncWith({ roleClaimPaths: ['custom.roles'] }, { custom: { roles: [] } });
      expect(sync).toHaveBeenCalledWith(337, [], SSOProviderType.OIDC, 1);
    });

    it.each([[null], [[]]])('falls back to the defaults when roleClaimPaths is %j', async (roleClaimPaths) => {
      const sync = await syncWith({ roleClaimPaths: roleClaimPaths as string[] | null }, { groups: ['admins'] });
      expect(sync).toHaveBeenCalledWith(
        337,
        [expect.objectContaining({ roleKey: 'user-manager' })],
        SSOProviderType.OIDC,
        1,
      );
    });

    it('still reads resource_access.<clientId>.roles by default but not when paths are configured', async () => {
      const claims = { resource_access: { 'test-client': { roles: ['admins'] } } };
      const byDefault = await syncWith({ clientId: 'test-client' }, claims);
      expect(byDefault).toHaveBeenCalledWith(
        337,
        [expect.objectContaining({ roleKey: 'user-manager' })],
        SSOProviderType.OIDC,
        1,
      );
      const custom = await syncWith({ clientId: 'test-client', roleClaimPaths: ['custom.roles'] }, claims);
      expect(custom).not.toHaveBeenCalled();
    });
  });

  describe('strategy options passed to passport-openidconnect', () => {
    function readOptions(strategy: SSOOIDCStrategy): { scope: unknown; skipUserProfile: unknown } {
      const internal = strategy as unknown as { _scope: unknown; _skipUserProfile: unknown };
      return { scope: internal._scope, skipUserProfile: internal._skipUserProfile };
    }

    it('filters configured `openid` from scopes so it is not passed twice', () => {
      const strategy = fixture.createStrategy(
        { scopes: ['openid', 'email', 'profile'] },
        { findOne: jest.fn(), updateOne: jest.fn(), buildUsernameFromSSOClaim: jest.fn(), createOne: jest.fn() },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      expect(readOptions(strategy).scope).toEqual(['email', 'profile']);
    });

    it('filters `openid` case-insensitively and trimmed from configured scopes', () => {
      const strategy = fixture.createStrategy(
        { scopes: [' OpenID ', 'Email', 'profile'] },
        { findOne: jest.fn(), updateOne: jest.fn(), buildUsernameFromSSOClaim: jest.fn(), createOne: jest.fn() },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      expect(readOptions(strategy).scope).toEqual(['Email', 'profile']);
    });

    it('uses default scopes (without openid) when scopes is unset', () => {
      const strategy = fixture.createStrategy(
        {},
        { findOne: jest.fn(), updateOne: jest.fn(), buildUsernameFromSSOClaim: jest.fn(), createOne: jest.fn() },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      expect(readOptions(strategy).scope).toEqual(['email', 'profile']);
    });

    it('uses default scopes (without openid) when scopes was cleared to null', () => {
      const strategy = fixture.createStrategy(
        { scopes: null },
        { findOne: jest.fn(), updateOne: jest.fn(), buildUsernameFromSSOClaim: jest.fn(), createOne: jest.fn() },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      expect(readOptions(strategy).scope).toEqual(['email', 'profile']);
    });

    it('uses default scopes (without openid) when scopes is an empty array', () => {
      const strategy = fixture.createStrategy(
        { scopes: [] },
        { findOne: jest.fn(), updateOne: jest.fn(), buildUsernameFromSSOClaim: jest.fn(), createOne: jest.fn() },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      expect(readOptions(strategy).scope).toEqual(['email', 'profile']);
    });

    it('passes `skipUserProfile: false` explicitly so the userinfo endpoint is always fetched', () => {
      const strategy = fixture.createStrategy(
        {},
        { findOne: jest.fn(), updateOne: jest.fn(), buildUsernameFromSSOClaim: jest.fn(), createOne: jest.fn() },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      expect(readOptions(strategy).skipUserProfile).toBe(false);
    });
  });

  describe('authenticate (per-request callback URL)', () => {
    it('passes callback URL from request to base strategy when set (no restart needed for URL changes)', () => {
      const baseAuthenticateSpy = jest.spyOn(Strategy.prototype, 'authenticate').mockImplementation(() => {
        /* noop: avoid running real Passport strategy */
      });
      const strategy = fixture.createStrategy(
        {},
        {
          findOne: jest.fn(),
          updateOne: jest.fn(),
          buildUsernameFromSSOClaim: jest.fn((s: string) => s),
          createOne: jest.fn(),
        },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      const dynamicCallback = 'https://api.example.com/api/auth/sso/oidc/1/callback?redirectTo=/dashboard';
      const req = { [SSO_OIDC_CALLBACK_URL_REQUEST_KEY]: dynamicCallback } as unknown as Parameters<
        SSOOIDCStrategy['authenticate']
      >[0];

      strategy.authenticate(req, undefined);

      expect(baseAuthenticateSpy).toHaveBeenCalledWith(req, { callbackURL: dynamicCallback });
      baseAuthenticateSpy.mockRestore();
    });

    it('passes through options when request has no callback URL key', () => {
      const baseAuthenticateSpy = jest.spyOn(Strategy.prototype, 'authenticate').mockImplementation(() => {
        /* noop */
      });
      const strategy = fixture.createStrategy(
        {},
        {
          findOne: jest.fn(),
          updateOne: jest.fn(),
          buildUsernameFromSSOClaim: jest.fn((s: string) => s),
          createOne: jest.fn(),
        },
        { findUserIdBySSO: jest.fn(), addAuthenticationDetails: jest.fn() },
      );
      const req = {} as unknown as Parameters<SSOOIDCStrategy['authenticate']>[0];
      const options = undefined;

      strategy.authenticate(req, options);

      expect(baseAuthenticateSpy).toHaveBeenCalledWith(req, options);
      baseAuthenticateSpy.mockRestore();
    });
  });
});

describe('OIDC Passport callback authentication context', () => {
  it('selects the request-aware six-argument callback and attaches verified context only to that request', async () => {
    const { OidcTokenVerifier, OidcVerificationUnavailableError } = await import('./oidc-token-verifier.service');
    const { EncryptionService } = await import('../../../../encryption/encryption.service');
    const claims = { sub: 'subject', sid: 'browser', iat: 1700000000 };
    const verifier = { verify: jest.fn().mockResolvedValue(claims) };
    const moduleRef = {
      get: (token: unknown) =>
        token === OidcTokenVerifier
          ? verifier
          : token === EncryptionService
            ? { encrypt: (value: string) => `encrypted:${value}` }
            : undefined,
    } as unknown as ModuleRef;
    const config = {
      ssoProviderId: 4,
      issuer: 'https://issuer',
      authorizationURL: 'https://issuer/auth',
      tokenURL: 'https://issuer/token',
      userInfoURL: 'https://issuer/me',
      clientId: 'client',
      clientSecret: 'secret',
      jwksURL: 'https://issuer/jwks',
    } as SsoOidcConfigurationRecord;
    const strategy = new SSOOIDCStrategy(moduleRef, config, 'https://app.example/callback', {} as OidcCookieStateStore);
    const user = { id: 7 } as AuthenticatedSessionUser;
    jest.spyOn(strategy, 'validateProfile').mockResolvedValue(user);
    const req = {};
    const verify = (strategy as unknown as { _verify: (...args: unknown[]) => void })._verify;
    expect(verify.length).toBe(10);
    await new Promise<void>((resolve, reject) =>
      verify(
        req,
        config.issuer,
        { id: 'subject', _json: { email_verified: false } },
        { id: 'subject' },
        {},
        'signed-id-token',
        'access-token',
        'refresh-token',
        {},
        (error: Error | null, principal: AuthenticatedSessionUser) => {
          if (error) return reject(error);
          expect(principal).toBe(user);
          resolve();
        },
      ),
    );
    expect(verifier.verify).toHaveBeenCalledWith('signed-id-token', config);
    // The userinfo response only reaches the strategy through the ten-argument verify callback.
    expect(strategy.validateProfile).toHaveBeenCalledWith(config.issuer, { id: 'subject' }, {}, expect.anything(), {
      email_verified: false,
    });
    expect(req).toEqual({
      ssoSessionContext: {
        protocol: 'OIDC',
        providerId: 4,
        issuer: config.issuer,
        subject: 'subject',
        providerIssuedAt: 1700000000000,
        sid: 'browser',
        idTokenEncrypted: 'encrypted:signed-id-token',
        refreshTokenEncrypted: 'encrypted:refresh-token',
        lastSsoSyncAt: expect.any(Number),
      },
    });
    expect(user).not.toHaveProperty('ssoSessionContext');
    verifier.verify.mockRejectedValue(new Error('Bad signature'));
    await expect(
      strategy.validate(
        {} as never,
        config.issuer,
        { id: 'subject' } as Profile,
        { id: 'subject' } as Profile,
        {},
        'bad-token',
      ),
    ).rejects.toThrow('verification failed');
    config.jwksURL = null;
    for (const code of ['ERR_JOSE_ALG_NOT_ALLOWED', 'ERR_JWKS_NO_MATCHING_KEY', 'ERR_JWT_EXPIRED']) {
      verifier.verify.mockRejectedValue(Object.assign(new Error('Invalid token'), { code }));
      await expect(
        strategy.validate(
          {} as never,
          config.issuer,
          { id: 'subject' } as Profile,
          { id: 'subject' } as Profile,
          {},
          'bad-token',
        ),
      ).rejects.toThrow('verification failed');
    }
    verifier.verify.mockRejectedValue(new OidcVerificationUnavailableError('No optional discovery'));
    const legacyRequest = {};
    await expect(
      strategy.validate(
        legacyRequest as never,
        config.issuer,
        { id: 'subject' } as Profile,
        { id: 'subject' } as Profile,
        {},
        'legacy-token',
      ),
    ).resolves.toBe(user);
    expect(legacyRequest).not.toHaveProperty('ssoSessionContext');
    expect(strategy.validateProfile).toHaveBeenLastCalledWith(
      config.issuer,
      { id: 'subject' },
      {},
      undefined,
      undefined,
    );

    // An identity check only reports who answered: no account is resolved, created, linked or signed in.
    jest.mocked(strategy.validateProfile).mockClear();
    const check: PendingSsoIdentityCheck = { userId: 7, sessionId: 'session-1' };
    const checkRequest = {};
    markSsoIdentityCheck(checkRequest as never, check);
    await strategy.validate(
      checkRequest as never,
      config.issuer,
      { id: 'subject' } as Profile,
      { id: 'subject' } as Profile,
      {},
      'legacy-token',
    );
    expect(check.identity).toEqual({
      providerType: SSOProviderType.OIDC,
      providerId: config.ssoProviderId,
      subject: 'subject',
    });
    expect(strategy.validateProfile).not.toHaveBeenCalled();
    expect(checkRequest).not.toHaveProperty('ssoSessionContext');
  });
});

describe('OIDC login without a refresh token', () => {
  const setup = async (providerTtl: number | null) => {
    const { OidcTokenVerifier } = await import('./oidc-token-verifier.service');
    const { EncryptionService } = await import('../../../../encryption/encryption.service');
    const { MetricsService } = await import('../../../../metrics/metrics.service');
    const metrics = { authSsoRefreshTokenMissingTotal: { inc: jest.fn() } };
    const verifier = { verify: jest.fn().mockResolvedValue({ sub: 'subject', iat: 1700000000 }) };
    const services = new Map<unknown, unknown>([
      [OidcTokenVerifier, verifier],
      [EncryptionService, { encrypt: (value: string) => `encrypted:${value}` }],
      [MetricsService, metrics],
    ]);
    const moduleRef = { get: (token: unknown) => services.get(token) } as unknown as ModuleRef;
    const config = {
      ssoProviderId: 4,
      issuer: 'https://issuer',
      authorizationURL: 'https://issuer/auth',
      tokenURL: 'https://issuer/token',
      userInfoURL: 'https://issuer/me',
      clientId: 'client',
      clientSecret: 'secret',
      permissionSyncTtlMinutes: providerTtl,
    } as SsoOidcConfigurationRecord;
    const strategy = new SSOOIDCStrategy(moduleRef, config, 'https://app.example/callback', {} as OidcCookieStateStore);
    jest.spyOn(strategy, 'validateProfile').mockResolvedValue({ id: 7 } as AuthenticatedSessionUser);
    const warn = jest.spyOn(strategy['logger'], 'warn').mockImplementation();
    const login = (refreshToken?: string) =>
      strategy.validate(
        {} as never,
        config.issuer,
        { id: 'subject' } as Profile,
        { id: 'subject' } as Profile,
        {},
        'id-token',
        'access',
        refreshToken,
      );
    return { strategy, login, metrics, warn };
  };

  it('warns and counts a missing refresh token when re-sync is enabled for the provider', async () => {
    const { login, metrics, warn } = await setup(60);
    await login(undefined);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('issued no refresh token'));
    expect(metrics.authSsoRefreshTokenMissingTotal.inc).toHaveBeenCalledWith({ provider_type: 'oidc' });
  });

  it('stays quiet when the login itself fails', async () => {
    const { strategy, login, metrics, warn } = await setup(60);
    jest.spyOn(strategy, 'validateProfile').mockRejectedValue(new Error('account linking required'));
    await expect(login(undefined)).rejects.toThrow('account linking required');
    expect(warn).not.toHaveBeenCalled();
    expect(metrics.authSsoRefreshTokenMissingTotal.inc).not.toHaveBeenCalled();
  });

  it.each([
    ['re-sync is set to 0', 0, undefined],
    ['re-sync is not configured', null, undefined],
    ['the IdP issued a refresh token', 60, 'refresh-token'],
  ])('stays quiet when %s', async (_label, providerTtl, refreshToken) => {
    const { login, metrics, warn } = await setup(providerTtl);
    await login(refreshToken);
    expect(warn).not.toHaveBeenCalled();
    expect(metrics.authSsoRefreshTokenMissingTotal.inc).not.toHaveBeenCalled();
  });
});
