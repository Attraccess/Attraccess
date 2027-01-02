import { AuthenticationType, SsoEmailLinking, SSOProviderType, type UserAccount } from '@attraccess/application-models';
import type { RbacService } from '../../../rbac/rbac.service';
import type { UsersService } from '../../../users/users.service';
import type { AuthService } from '../../auth.service';
import type { SessionService } from '../../session.service';
import { SsoEmailLinker, type SsoEmailLinkInput } from './sso-email-linker.service';

const { LOCAL_PASSWORD, SSO, TOTP } = AuthenticationType;

describe('SsoEmailLinker', () => {
  const transaction = { tag: 'transaction' };
  const input: SsoEmailLinkInput = {
    providerType: SSOProviderType.OIDC,
    providerId: 2,
    subject: 'keycloak-id',
    emailVerified: true,
    emailLinking: SsoEmailLinking.UNLINKED,
  };
  const relink = { ...input, emailLinking: SsoEmailLinking.RELINK };

  function setup(
    account: Partial<Omit<UserAccount, 'authenticationDetails'>> & { credentials?: AuthenticationType[] } = {},
    {
      permissions = ['resources.read'],
      ssoProviderId = 1,
      otherAccess = false,
    }: { permissions?: string[]; ssoProviderId?: number; otherAccess?: boolean } = {},
  ) {
    const { credentials = [LOCAL_PASSWORD], ...fields } = account;
    const steps: string[] = [];
    const user = {
      id: 9,
      isDisabled: false,
      isEmailVerified: true,
      emailVerificationToken: null,
      ...fields,
      authenticationDetails: credentials.map((type) => ({ type })),
    };
    const users = {
      findOne: jest.fn().mockResolvedValue(user),
      updateOne: jest.fn(async (id: number, changes: object) => ({ id, ...changes })),
      withTransaction: jest.fn((work: (context: unknown) => unknown) => work(transaction)),
    };
    const auth = {
      findSSOAuthenticationDetail: jest
        .fn()
        .mockResolvedValue(
          credentials.includes(SSO) ? { providerType: SSOProviderType.OIDC, providerId: ssoProviderId } : null,
        ),
      hasOtherAccess: jest.fn().mockResolvedValue(otherAccess),
      lockSsoProvider: jest.fn().mockResolvedValue(undefined),
      replaceCredentialsWithSso: jest.fn(async () => void steps.push('link')),
    };
    const rbac = {
      getEffectivePermissions: jest.fn().mockResolvedValue(new Set(permissions)),
      syncSsoRoles: jest.fn(async () => {
        steps.push('roles');
        return { added: [], removed: ['billing-manager'], updated: [] };
      }),
      invalidateAllPermissions: jest.fn().mockResolvedValue(undefined),
    };
    const sessions = { revokeAllUserSessions: jest.fn(async () => void steps.push('sessions')) };
    const linker = new SsoEmailLinker(
      users as unknown as UsersService,
      auth as unknown as AuthService,
      rbac as unknown as RbacService,
      sessions as unknown as SessionService,
    );
    return { linker, users, auth, rbac, sessions, steps };
  }

  async function expectRefused(test: ReturnType<typeof setup>, attempt: SsoEmailLinkInput) {
    await expect(test.linker.tryLink(attempt, 9)).resolves.toBeNull();
    expect(test.steps).toEqual([]);
    expect(test.users.updateOne).not.toHaveBeenCalled();
  }

  it('links an account with a password, voids its pending links and ends its sessions', async () => {
    const { linker, users, auth, steps } = setup();
    await expect(linker.tryLink(input, 9)).resolves.toMatchObject({ user: { id: 9, isEmailVerified: true } });
    expect(auth.replaceCredentialsWithSso).toHaveBeenCalledWith(
      9,
      { providerType: SSOProviderType.OIDC, providerId: 2, subject: 'keycloak-id' },
      transaction,
    );
    expect(users.updateOne).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ isEmailVerified: true, emailVerificationToken: null, passwordResetToken: null }),
      transaction,
    );
    expect(steps).toEqual(['link', 'sessions']);
  });

  it('links an invited person who never accepted the invitation', async () => {
    const { linker } = setup({ credentials: [], isEmailVerified: false, emailVerificationToken: 'invitation' });
    await expect(linker.tryLink(input, 9)).resolves.toMatchObject({ user: { isEmailVerified: true } });
  });

  it('leaves an unverified account alone that has a passkey or token but no credential', async () => {
    const account = { credentials: [], isEmailVerified: false, emailVerificationToken: 'pending-change' };
    await expectRefused(setup(account, { otherAccess: true }), relink);
  });

  it('keeps the link when the sessions could not be ended', async () => {
    const { linker, sessions } = setup();
    sessions.revokeAllUserSessions.mockRejectedValue(new Error('session store is down'));
    await expect(linker.tryLink(input, 9)).resolves.toMatchObject({ user: { id: 9 } });
  });

  it.each([
    ['linking is off', { emailLinking: SsoEmailLinking.OFF }],
    ['linking was never configured', { emailLinking: undefined }],
    ['the provider does not say whether the email is verified', { emailVerified: undefined }],
    ['the provider says the email is not verified', { emailVerified: false }],
  ])('does nothing when %s', async (_case, override) => {
    const test = setup();
    await expectRefused(test, { ...input, ...override });
    expect(test.users.findOne).not.toHaveBeenCalled();
  });

  it.each([
    ['disabled', { isDisabled: true }],
    ['protected by two-factor authentication', { credentials: [LOCAL_PASSWORD, TOTP] }],
    ['unverified but has a password', { isEmailVerified: false }],
  ])('leaves an account alone that is %s', async (_case, account) => {
    await expectRefused(setup(account), relink);
  });

  it.each(['system.settings.manage', 'system.sso.manage', 'users.roles.manage', 'users.update'])(
    'leaves an account alone that holds %s',
    async (permission) => {
      const test = setup({}, { permissions: ['resources.read', permission] });
      await expectRefused(test, relink);
      expect(test.rbac.getEffectivePermissions).toHaveBeenCalledWith(9, true);
    },
  );

  it('links accounts that may only read users or manage resources', async () => {
    const { linker } = setup({}, { permissions: ['users.read', 'resources.update'] });
    await expect(linker.tryLink(input, 9)).resolves.not.toBeNull();
  });

  describe('accounts linked to another SSO identity', () => {
    it.each([1, 2])('stay as they are without relinking (provider %p)', async (ssoProviderId) => {
      await expectRefused(setup({ credentials: [SSO] }, { ssoProviderId }), input);
    });

    it('move to the new provider, losing the roles of the old one first', async () => {
      const { linker, rbac, steps } = setup({ credentials: [SSO] });
      await expect(linker.tryLink(relink, 9)).resolves.toMatchObject({
        released: { providerType: SSOProviderType.OIDC, providerId: 1, changes: { removed: ['billing-manager'] } },
      });
      expect(rbac.syncSsoRoles).toHaveBeenCalledWith(9, [], SSOProviderType.OIDC, 1, transaction);
      expect(rbac.invalidateAllPermissions).toHaveBeenCalled();
      expect(steps).toEqual(['roles', 'link', 'sessions']);
    });

    it('keep their roles when the same provider sends a new subject', async () => {
      const { linker, steps } = setup({ credentials: [SSO] }, { ssoProviderId: 2 });
      await expect(linker.tryLink(relink, 9)).resolves.not.toBeNull();
      expect(steps).toEqual(['link', 'sessions']);
    });

    it('move although the old provider never confirmed the address', async () => {
      const { linker } = setup({ credentials: [SSO], isEmailVerified: false });
      await expect(linker.tryLink(relink, 9)).resolves.not.toBeNull();
    });

    it('stay when the unconfirmed address was entered in Attraccess', async () => {
      await expectRefused(
        setup({ credentials: [SSO], isEmailVerified: false, emailVerificationToken: 'pending-change' }),
        relink,
      );
    });
  });
});
