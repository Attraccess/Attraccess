import { SSOProviderType } from '@attraccess/application-models';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { LicenseError } from '../../../license/license.service';
import { SelfIdentityCheckMethod, SelfIdentityCheckRequirement } from './self-identity-check.dto';
import { SelfIdentityCheckService } from './self-identity-check.service';

const { PASSWORD, PASSKEY, SSO } = SelfIdentityCheckMethod;

describe('SelfIdentityCheckService', () => {
  const caller = {
    userId: 7,
    sessionId: 'session-1',
    requestOrigin: 'https://app.example',
    origin: { actor: { id: 7, authenticationMethod: 'session' as const }, request: {} },
  };
  const link = { providerType: SSOProviderType.OIDC, providerId: 1 };
  const provider = { id: 1, name: 'Company', oidcConfiguration: {}, samlConfiguration: null };
  const auth = { findSSOAuthenticationDetail: jest.fn(), hasLocalPassword: jest.fn() };
  const twoFactor = { checkCode: jest.fn() };
  const passkeys = { listForUser: jest.fn() };
  const sso = { getProviderByTypeAndIdWithConfiguration: jest.fn() };
  const license = { verifyLicense: jest.fn() };
  const passwordCheck = { run: jest.fn() };
  const passkeyConfirmation = { assertConfirmed: jest.fn() };
  const ssoConfirmation = { isConfirmed: jest.fn(), consume: jest.fn() };
  const audit = { record: jest.fn() };
  const service = new SelfIdentityCheckService(
    auth as never,
    twoFactor as never,
    passkeys as never,
    sso as never,
    license as never,
    passwordCheck as never,
    passkeyConfirmation as never,
    ssoConfirmation as never,
    audit as never,
  );

  const account = (has: { password?: boolean; sso?: boolean; passkey?: boolean }) => {
    auth.hasLocalPassword.mockResolvedValue(has.password ?? false);
    auth.findSSOAuthenticationDetail.mockResolvedValue(has.sso ? link : null);
    passkeys.listForUser.mockResolvedValue(has.passkey ? [{ id: 3 }] : []);
  };

  beforeEach(() => {
    jest.resetAllMocks();
    twoFactor.checkCode.mockResolvedValue('not_enabled');
    sso.getProviderByTypeAndIdWithConfiguration.mockResolvedValue(provider);
    ssoConfirmation.isConfirmed.mockResolvedValue(false);
  });

  it.each([
    [{ password: true }, [PASSWORD], 'REQUIRED'],
    [{ password: true, passkey: true }, [PASSWORD, PASSKEY], 'REQUIRED'],
    [{ sso: true }, [SSO], 'REQUIRED'],
    [{ sso: true, passkey: true }, [SSO, PASSKEY], 'REQUIRED'],
    // A leftover password of an SSO user signs nobody in, so it proves nothing.
    [{ sso: true, password: true }, [SSO], 'REQUIRED'],
    [{ passkey: true }, [PASSKEY], 'REQUIRED'],
    [{}, [], 'UNAVAILABLE'],
  ] as const)('offers what the account can sign in with: %j', async (has, methods, requirement) => {
    account(has);
    await expect(service.optionsFor(7, 'session-1')).resolves.toMatchObject({
      methods,
      requirement: SelfIdentityCheckRequirement[requirement],
    });
  });

  it('tells the page about the code, the provider and an SSO confirmation', async () => {
    account({ password: true });
    twoFactor.checkCode.mockResolvedValue('missing');
    await expect(service.optionsFor(7, 'session-1')).resolves.toMatchObject({
      twoFactorCodeRequired: true,
      isSsoUser: false,
      ssoProvider: null,
      ssoConfirmed: false,
    });
    account({ sso: true });
    ssoConfirmation.isConfirmed.mockResolvedValue(true);
    await expect(service.optionsFor(7, 'session-1')).resolves.toMatchObject({
      twoFactorCodeRequired: false,
      isSsoUser: true,
      ssoProvider: { id: 1, type: SSOProviderType.OIDC, name: 'Company' },
      ssoConfirmed: true,
    });
  });

  describe('an SSO link nobody can sign in with', () => {
    const unlicensed = () =>
      license.verifyLicense.mockRejectedValue(new LicenseError('SSO', LicenseRefusalCode.KeyNotConfigured));

    it.each([
      ['deleted provider', () => sso.getProviderByTypeAndIdWithConfiguration.mockResolvedValue(null)],
      ['SSO not licensed', unlicensed],
      ['no provider on the link', () => auth.findSSOAuthenticationDetail.mockResolvedValue({})],
    ])('needs the passkey if there is one, otherwise no check: %s', async (_name, breakLink) => {
      account({ sso: true });
      breakLink();
      await expect(service.assertConfirmed(caller, undefined)).resolves.toBeUndefined();

      passkeys.listForUser.mockResolvedValue([{ id: 3 }]);
      await expect(service.assertConfirmed(caller, undefined)).rejects.toThrow('IdentityCheckRequired');
    });

    it('asks a linked account for its password while SSO is missing', async () => {
      account({ sso: true, password: true });
      unlicensed();
      await expect(service.optionsFor(7, 'session-1')).resolves.toMatchObject({
        methods: [PASSWORD],
        requirement: SelfIdentityCheckRequirement.REQUIRED,
        isSsoUser: false,
        ssoProvider: null,
      });
    });

    it('does not skip the check when the license cannot be read', async () => {
      account({ sso: true });
      license.verifyLicense.mockRejectedValue(new Error('database down'));
      await expect(service.assertConfirmed(caller, undefined)).rejects.toThrow('database down');
    });
  });

  it('refuses a missing check, a method the account does not have, and an account without any', async () => {
    account({ password: true });
    await expect(service.assertConfirmed(caller, undefined)).rejects.toThrow(
      new ForbiddenException('IdentityCheckRequired'),
    );
    for (const method of [SSO, PASSKEY]) {
      await expect(service.assertConfirmed(caller, { method })).rejects.toThrow('IdentityCheckRequired');
    }
    account({});
    await expect(service.assertConfirmed(caller, { method: PASSWORD })).rejects.toThrow(
      new ConflictException('NoLocalPassword'),
    );
    expect(passwordCheck.run).not.toHaveBeenCalled();
    expect(ssoConfirmation.consume).not.toHaveBeenCalled();
    expect(passkeyConfirmation.assertConfirmed).not.toHaveBeenCalled();
  });

  it('passes the password and the code to the password check', async () => {
    account({ password: true });
    const check = { method: PASSWORD, currentPassword: 'old', twoFactorCode: '123456' };
    await service.assertConfirmed(caller, check);
    expect(passwordCheck.run).toHaveBeenCalledWith(7, check, caller.origin, expect.any(Function));
    passwordCheck.run.mockRejectedValue(new ForbiddenException('CurrentPasswordInvalid'));
    await expect(service.assertConfirmed(caller, check)).rejects.toThrow('CurrentPasswordInvalid');
  });

  it('passes the answer to the passkey confirmation', async () => {
    account({ passkey: true });
    await service.assertConfirmed(caller, { method: PASSKEY, passkeyResponse: { id: 'credential' } });
    expect(passkeyConfirmation.assertConfirmed).toHaveBeenCalledWith(
      7,
      'session-1',
      { id: 'credential' },
      caller.requestOrigin,
      caller.origin,
    );
  });

  it('uses up the SSO confirmation, and asks for one when there is none', async () => {
    account({ sso: true });
    ssoConfirmation.consume.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await service.assertConfirmed(caller, { method: SSO });
    expect(audit.record).not.toHaveBeenCalled();
    await expect(service.assertConfirmed(caller, { method: SSO })).rejects.toThrow('SsoConfirmationRequired');
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failed' }));
  });
});
