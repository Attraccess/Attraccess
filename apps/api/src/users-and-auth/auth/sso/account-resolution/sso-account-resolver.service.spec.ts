import { UnauthorizedException } from '@nestjs/common';
import type { UserRecord } from '@attraccess/application-models';
import { AuthenticationType, SsoEmailLinking, SSOProviderType } from '@attraccess/application-models';
import { AuthService } from '../../auth.service';
import { AccountLinkingRequiredException } from '../oidc/exceptions/account-linking-required.exception';
import { SsoEmailLinker } from './sso-email-linker.service';
import { SsoAccountResolver, SsoProvisioningHook } from './sso-account-resolver.service';

describe('SsoAccountResolver', () => {
  const manager = { tag: 'manager' };
  const input = {
    providerType: SSOProviderType.SAML,
    providerId: 3,
    subject: 'name-id',
    email: 'user@example.com',
    emailVerified: undefined as boolean | undefined,
    usernameClaim: 'Some Name',
  };

  function setup({
    bound = null,
    byEmail = null,
    hook,
    boundNames = {},
    linkedByEmail = null,
  }: {
    bound?: number | null;
    byEmail?: Partial<UserRecord> | null;
    hook?: SsoProvisioningHook;
    boundNames?: Partial<UserRecord>;
    linkedByEmail?: Partial<UserRecord> | null;
  } = {}) {
    const users = {
      findOne: jest.fn(async (query: Record<string, unknown>) =>
        'id' in query ? ({ id: query.id, ...boundNames } as UserRecord) : (byEmail as UserRecord | null),
      ),
      updateOne: jest.fn(async (id: number, changes: object) => ({ id, ...boundNames, ...changes }) as UserRecord),
      createOne: jest.fn(async () => ({ id: 77 }) as UserRecord),
      buildUsernameFromSSOClaim: jest.fn((value: string) => `built:${value}`),
      recordCreatedUser: jest.fn(),
      withTransaction: jest.fn((work: (m: unknown) => unknown) => work(manager)),
    };
    const auth = {
      findUserIdBySSO: jest.fn().mockResolvedValue(bound),
      addAuthenticationDetails: jest.fn().mockResolvedValue({}),
    };
    const linker = { tryLink: jest.fn().mockResolvedValue(linkedByEmail && { user: linkedByEmail }) };
    const resolver = new SsoAccountResolver(
      users as unknown as UserRecordsService,
      auth as unknown as AuthService,
      linker as unknown as SsoEmailLinker,
      hook,
    );
    return { users, auth, linker, resolver };
  }

  it('returns the user bound to (type, provider, subject) without touching email or creation', async () => {
    const { resolver, users, auth } = setup({ bound: 5 });
    await expect(resolver.resolveSsoUser(input)).resolves.toEqual({ user: { id: 5 }, created: false, linked: false });
    expect(auth.findUserIdBySSO).toHaveBeenCalledWith(SSOProviderType.SAML, 3, 'name-id');
    expect(users.findOne).not.toHaveBeenCalledWith({ email: 'user@example.com' });
    expect(users.createOne).not.toHaveBeenCalled();
  });

  it.each([undefined, true])(
    'requires account linking for an email match without binding (emailVerified %p), whatever its auth details',
    async (emailVerified) => {
      const { resolver, users, auth } = setup({ byEmail: { id: 9, authenticationDetails: [] } });
      await expect(resolver.resolveSsoUser({ ...input, emailVerified })).rejects.toMatchObject({
        email: 'user@example.com',
        externalId: 'name-id',
        providerId: 3,
        providerType: SSOProviderType.SAML,
      });
      await expect(resolver.resolveSsoUser({ ...input, emailVerified })).rejects.toBeInstanceOf(
        AccountLinkingRequiredException,
      );
      expect(users.createOne).not.toHaveBeenCalled();
      expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
    },
  );

  it('creates the user and its binding in one transaction when nothing matches', async () => {
    const { resolver, users, auth } = setup();
    await expect(resolver.resolveSsoUser(input)).resolves.toEqual({ user: { id: 77 }, created: true, linked: false });
    expect(users.withTransaction).toHaveBeenCalledTimes(1);
    expect(users.buildUsernameFromSSOClaim).toHaveBeenCalledWith('Some Name', 'user@example.com');
    expect(users.createOne).toHaveBeenCalledWith(
      { username: 'built:Some Name', email: 'user@example.com', externalIdentifier: null, isEmailVerified: true },
      manager,
    );
    expect(auth.addAuthenticationDetails).toHaveBeenCalledWith(
      77,
      {
        type: AuthenticationType.SSO,
        details: { providerId: 3, providerType: SSOProviderType.SAML, subject: 'name-id' },
      },
      manager,
    );
  });

  it('records the created-user metrics only after the transaction committed', async () => {
    const created = setup();
    await created.resolver.resolveSsoUser(input);
    expect(created.users.recordCreatedUser).toHaveBeenCalledWith({ id: 77 });
    const failing = setup();
    failing.auth.addAuthenticationDetails.mockRejectedValue(new Error('binding failed'));
    await expect(failing.resolver.resolveSsoUser(input)).rejects.toThrow('binding failed');
    expect(failing.users.recordCreatedUser).not.toHaveBeenCalled();
  });

  it('falls back to the email as username claim', async () => {
    const { resolver, users } = setup();
    await resolver.resolveSsoUser({ ...input, usernameClaim: undefined });
    expect(users.buildUsernameFromSSOClaim).toHaveBeenCalledWith('user@example.com', 'user@example.com');
  });

  it('lets the provisioning hook reject without creating anything', async () => {
    const hook: SsoProvisioningHook = jest.fn().mockResolvedValue('reject');
    const { resolver, users, auth } = setup({ hook });
    await expect(resolver.resolveSsoUser(input)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(hook).toHaveBeenCalledWith(expect.objectContaining({ subject: 'name-id', emailTrusted: true }));
    expect(users.createOne).not.toHaveBeenCalled();
    expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
  });

  it('does not consult the hook when the identity is bound or the email matches', async () => {
    const hook: SsoProvisioningHook = jest.fn().mockResolvedValue('create');
    await setup({ bound: 5, hook }).resolver.resolveSsoUser(input);
    await setup({ byEmail: { id: 9 }, hook })
      .resolver.resolveSsoUser(input)
      .catch(() => undefined);
    expect(hook).not.toHaveBeenCalled();
  });

  it('skips the email match for an unverified email and creates an unverified user', async () => {
    const { resolver, users } = setup();
    await resolver.resolveSsoUser({ ...input, emailVerified: false });
    expect(users.createOne).toHaveBeenCalledWith(expect.objectContaining({ isEmailVerified: false }), manager);
  });

  it('rejects an unverified email that collides with an existing account, never linking', async () => {
    const { resolver, users, auth } = setup({ byEmail: { id: 9 } });
    const error = await resolver.resolveSsoUser({ ...input, emailVerified: false }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(error).toMatchObject({ message: 'SSO_EMAIL_NOT_VERIFIED' });
    expect(users.createOne).not.toHaveBeenCalled();
    expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
  });

  it('lets a hook fail the login with its own error', async () => {
    const coded = new UnauthorizedException('SSO_PROVISIONING_DISABLED');
    const { resolver, users } = setup({ hook: jest.fn().mockRejectedValue(coded) });
    await expect(resolver.resolveSsoUser(input)).rejects.toBe(coded);
    expect(users.createOne).not.toHaveBeenCalled();
  });

  it('matches and stores the email without surrounding whitespace', async () => {
    const linked = setup({ byEmail: { id: 9 } });
    await expect(linked.resolver.resolveSsoUser({ ...input, email: ' user@example.com ' })).rejects.toMatchObject({
      email: 'user@example.com',
    });
    expect(linked.users.findOne).toHaveBeenCalledWith({ email: 'user@example.com' });
    const created = setup();
    await created.resolver.resolveSsoUser({ ...input, email: ' user@example.com ' });
    expect(created.users.createOne).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'user@example.com' }),
      manager,
    );
  });

  it('fails closed when the email lookup fails instead of treating it as no match', async () => {
    const { resolver, users } = setup();
    users.findOne.mockRejectedValue(new Error('db down'));
    await expect(resolver.resolveSsoUser(input)).rejects.toThrow('db down');
    expect(users.createOne).not.toHaveBeenCalled();
  });

  it('signs in the account the email linker linked, handing it what the provider said', async () => {
    const { resolver, users, linker } = setup({ byEmail: { id: 9 }, linkedByEmail: { id: 9, isEmailVerified: true } });
    const linking = { ...input, emailVerified: true, emailLinking: SsoEmailLinking.UNLINKED };
    await expect(resolver.resolveSsoUser(linking)).resolves.toEqual({
      user: { id: 9, isEmailVerified: true },
      created: false,
      linked: true,
    });
    expect(linker.tryLink).toHaveBeenCalledWith(linking, 9);
    expect(users.createOne).not.toHaveBeenCalled();
  });

  describe('confirmation of the email address of a linked account', () => {
    const unverified = { email: 'user@example.com', isEmailVerified: false };

    it('is taken over, so that passkey sign-in works', async () => {
      const { resolver, users } = setup({ bound: 5, boundNames: unverified });
      await resolver.resolveSsoUser({ ...input, email: 'User@Example.com', emailVerified: true });
      expect(users.updateOne).toHaveBeenCalledWith(5, {
        isEmailVerified: true,
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
      });
    });

    it.each([
      ['the provider does not say', { emailVerified: undefined }],
      ['the provider denies it', { emailVerified: false }],
      ['it is for another address', { emailVerified: true, email: 'other@example.com' }],
    ])('is not assumed when %s', async (_case, claims) => {
      const { resolver, users } = setup({ bound: 5, boundNames: unverified });
      await resolver.resolveSsoUser({ ...input, ...claims });
      expect(users.updateOne).not.toHaveBeenCalled();
    });
  });

  describe('names from the identity provider', () => {
    it('stores the released names when it creates the account', async () => {
      const { resolver, users } = setup();
      await resolver.resolveSsoUser({ ...input, firstName: 'Ada', lastName: 'Lovelace' });
      expect(users.createOne).toHaveBeenCalledWith(
        expect.objectContaining({ firstName: 'Ada', lastName: 'Lovelace' }),
        manager,
      );
    });

    it('updates a bound user whose names changed, writing only the changed ones', async () => {
      const { resolver, users } = setup({ bound: 5, boundNames: { firstName: 'Ada', lastName: 'Byron' } });
      const result = await resolver.resolveSsoUser({ ...input, firstName: 'Ada', lastName: 'Lovelace' });
      expect(users.updateOne).toHaveBeenCalledWith(5, { lastName: 'Lovelace' });
      expect(result.user).toMatchObject({ firstName: 'Ada', lastName: 'Lovelace' });
    });

    it('writes nothing when the names did not change or the claims are missing', async () => {
      const { resolver, users } = setup({ bound: 5, boundNames: { firstName: 'Ada', lastName: 'Lovelace' } });
      await resolver.resolveSsoUser({ ...input, firstName: 'Ada', lastName: 'Lovelace' });
      await resolver.resolveSsoUser({ ...input, firstName: undefined, lastName: undefined });
      expect(users.updateOne).not.toHaveBeenCalled();
    });

    it('compares the name as it would be stored, so an untidy claim does not write at every login', async () => {
      const { resolver, users } = setup({ bound: 5, boundNames: { firstName: 'Ada', lastName: 'x'.repeat(99) } });
      await resolver.resolveSsoUser({ ...input, firstName: ' Ada\u0000 ', lastName: `${'x'.repeat(99)} tail` });
      expect(users.updateOne).not.toHaveBeenCalled();
    });

    it('stores a released name without control characters when it creates the account', async () => {
      const { resolver, users } = setup();
      await resolver.resolveSsoUser({ ...input, firstName: 'A\u0000da', lastName: ' \u0000 ' });
      expect(users.createOne).toHaveBeenCalledWith(
        expect.objectContaining({ firstName: 'Ada', lastName: undefined }),
        manager,
      );
    });
  });
});
