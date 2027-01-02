import {
  AuthenticationType,
  SsoEmailLinking,
  SSOProviderType,
  UserRoleSource,
  type SsoOidcConfigurationRecord,
} from '@attraccess/application-models';
import type { ModuleRef } from '@nestjs/core';
import type { Profile } from 'passport-openidconnect';
import type { DataSource } from 'typeorm';
import { createOidcTestServices } from '../../../../e2e/sso/oidc/services.test-fixture';
import { closeTestDataSource, createTestDataSource } from '../../../../test-utils/test-database';
import type { OidcCookieStateStore } from '../oidc/oidc-cookie-state-store';
import { SSOOIDCStrategy } from '../oidc/oidc.strategy';
import { SSOService } from '../sso.service';
import { AccountLinkingRequiredException } from '../oidc/exceptions/account-linking-required.exception';

jest.setTimeout(120_000);

const EMAIL = 'member@example.com';
const OLD_PROVIDER = 1;
const NEW_PROVIDER = 2;

describe('linking accounts by verified email, on a real database', () => {
  let source: DataSource;
  let services: ReturnType<typeof createOidcTestServices>;
  let audited: jest.Mock;
  const originalSecret = process.env.AUTH_SESSION_SECRET;

  beforeAll(() => {
    process.env.AUTH_SESSION_SECRET = 'email-linking-test-secret';
  });
  afterAll(() => {
    if (originalSecret === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = originalSecret;
  });

  beforeEach(async () => {
    source = await createTestDataSource();
    await source.query(
      `INSERT INTO "sso_provider" ("id", "name", "type") VALUES ($1, 'Old', 'OIDC'), ($2, 'New', 'OIDC')`,
      [OLD_PROVIDER, NEW_PROVIDER],
    );
    services = createOidcTestServices(source);
    audited = jest.fn().mockResolvedValue(undefined);
    // the first account of an installation becomes its administrator
    await services.usersService.createOne({ username: 'first', email: 'first@example.com', externalIdentifier: null });
  });
  afterEach(() => closeTestDataSource(source));

  function signIn(
    providerId: number,
    subject: string,
    claims: Record<string, unknown>,
    config: Partial<SsoOidcConfigurationRecord> = {},
  ) {
    const configuration = {
      ssoProviderId: providerId,
      issuer: 'https://sso.example.com',
      authorizationURL: 'https://sso.example.com/auth',
      tokenURL: 'https://sso.example.com/token',
      userInfoURL: 'https://sso.example.com/userinfo',
      clientId: 'attraccess',
      clientSecret: 'secret',
      ...config,
    } as SsoOidcConfigurationRecord;
    const strategy = new SSOOIDCStrategy(
      {
        get: (token: unknown) =>
          token === SSOService ? { recordSignInProvisioning: audited } : services.mockModuleRef.get(token as never),
      } as unknown as ModuleRef,
      configuration,
      'https://attraccess.example.com/callback',
      {} as OidcCookieStateStore,
    );
    return strategy.validateProfile('https://sso.example.com', { id: subject } as Profile, undefined, {
      email: EMAIL,
      ...claims,
    });
  }

  const ssoRoles = async (userId: number) =>
    (await services.rbacService.getUserRoles(userId))
      .filter((assignment) => assignment.source === UserRoleSource.SSO)
      .map((assignment) => [assignment.role.key, assignment.ssoProviderId]);

  it('moves an account to a new provider and keeps it when the email changes there later', async () => {
    const before = await signIn(
      OLD_PROVIDER,
      'old-id',
      { email_verified: false, groups: ['workshop', 'billing'] },
      { roleMappings: { 'resource-manager': ['workshop'], 'billing-manager': ['billing'] } },
    );
    expect(before.isEmailVerified).toBe(false);
    const config = { emailLinking: SsoEmailLinking.RELINK, roleMappings: { 'resource-manager': ['workshop'] } };

    const moved = await signIn(NEW_PROVIDER, 'new-id', { email_verified: true, groups: ['workshop'] }, config);

    expect(moved.id).toBe(before.id);
    expect(moved.isEmailVerified).toBe(true);
    expect(await ssoRoles(before.id)).toEqual([['resource-manager', NEW_PROVIDER]]);
    const { OIDC } = SSOProviderType;
    expect(audited).toHaveBeenCalledWith(OIDC, NEW_PROVIDER, before.id, 'user_linked', { userLinked: true });
    expect(audited).toHaveBeenCalledWith(OIDC, OLD_PROVIDER, before.id, 'permissions_synced', {
      added: [],
      removed: expect.arrayContaining(['resource-manager', 'billing-manager']),
      updated: [],
    });
    const later = await signIn(NEW_PROVIDER, 'new-id', { email: 'renamed@example.com', email_verified: true }, config);
    expect(later.id).toBe(before.id);
    expect(await services.authService.findUserIdBySSO(SSOProviderType.OIDC, OLD_PROVIDER, 'old-id')).toBeNull();
  });

  it('signs in somebody who was invited but never set a password', async () => {
    const invited = await services.usersService.createOne({
      username: 'member',
      email: EMAIL,
      externalIdentifier: null,
    });
    await services.authService.generateEmailVerificationToken(invited);

    const user = await signIn(
      NEW_PROVIDER,
      'new-id',
      { email_verified: true },
      { emailLinking: SsoEmailLinking.UNLINKED },
    );

    expect(user.id).toBe(invited.id);
    expect(await services.usersService.findOne({ id: invited.id })).toMatchObject({
      isEmailVerified: true,
      emailVerificationToken: null,
    });
  });

  it('does not revive the passkey of somebody who entered the address and lost their SSO link', async () => {
    const other = await signIn(OLD_PROVIDER, 'old-id', { email: 'other@example.com', email_verified: true });
    await services.usersService.changeEmail(other.id, EMAIL, other);
    await source.query(
      `INSERT INTO "passkey" ("userId", "credentialId", "publicKey", "name") VALUES ($1, 'credential', 'key', 'Phone')`,
      [other.id],
    );
    await source.query(`DELETE FROM "sso_provider" WHERE "id" = $1`, [OLD_PROVIDER]);
    await source.query(`DELETE FROM "authentication_detail" WHERE "userId" = $1`, [other.id]);

    await expect(
      signIn(NEW_PROVIDER, 'new-id', { email_verified: true }, { emailLinking: SsoEmailLinking.RELINK }),
    ).rejects.toBeInstanceOf(AccountLinkingRequiredException);
  });

  it('keeps the roles of the old provider when the move fails', async () => {
    const before = await signIn(
      OLD_PROVIDER,
      'old-id',
      { email_verified: true, groups: ['billing'] },
      { roleMappings: { 'billing-manager': ['billing'] } },
    );
    await source.query(`DELETE FROM "sso_provider" WHERE "id" = $1`, [NEW_PROVIDER]);

    await expect(
      signIn(NEW_PROVIDER, 'new-id', { email_verified: true }, { emailLinking: SsoEmailLinking.RELINK }),
    ).rejects.toThrow();

    expect(await ssoRoles(before.id)).toEqual([['billing-manager', OLD_PROVIDER]]);
    expect(await services.authService.findUserIdBySSO(SSOProviderType.OIDC, OLD_PROVIDER, 'old-id')).toBe(before.id);
  });

  it('removes the password of an account it links', async () => {
    const member = await services.usersService.createOne({
      username: 'member',
      email: EMAIL,
      externalIdentifier: null,
      isEmailVerified: true,
    });
    await services.authService.addAuthenticationDetails(member.id, {
      type: AuthenticationType.LOCAL_PASSWORD,
      details: { password: 'correct horse battery staple' },
    });

    await signIn(NEW_PROVIDER, 'new-id', { email_verified: true }, { emailLinking: SsoEmailLinking.UNLINKED });

    const account = await services.usersService.findOne({ id: member.id }, ['authenticationDetails']);
    expect(account.authenticationDetails.map((detail) => detail.type)).toEqual([AuthenticationType.SSO]);
  });

  it.each([
    ['the option is off', { email: EMAIL, email_verified: true }, {}],
    ['the provider does not confirm the email', { email: EMAIL }, { emailLinking: SsoEmailLinking.RELINK }],
    [
      'the account is an administrator',
      { email: 'first@example.com', email_verified: true },
      { emailLinking: SsoEmailLinking.RELINK },
    ],
  ])('still asks for the password when %s', async (_case, claims, config) => {
    await services.usersService.createOne({ username: 'member', email: EMAIL, externalIdentifier: null });

    await expect(signIn(NEW_PROVIDER, 'new-id', claims, config)).rejects.toBeInstanceOf(
      AccountLinkingRequiredException,
    );

    expect(await services.authService.findUserIdBySSO(SSOProviderType.OIDC, NEW_PROVIDER, 'new-id')).toBeNull();
  });
});
