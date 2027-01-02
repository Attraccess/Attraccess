import type { TotpCredentialRecord } from '@attraccess/application-models';
import type { SettingsRows } from '../../settings/settings-rows.port';
import type { SettingsService } from '../../settings/settings.service';
import type { EncryptionService } from '../../encryption/encryption.service';
import type { MetricsService } from '../../metrics/metrics.service';
import type { TotpStore } from './credentials/credential-store.port';
import { TwoFactorPolicy } from './two-factor.dto';
import { TwoFactorService, type TwoFactorUser } from './two-factor.service';
jest.mock('otplib', () => ({
  verify: jest.fn(),
  generateSecret: jest.fn().mockReturnValue('TOTP-FIXTURE'),
  generateURI: jest.fn().mockReturnValue('otpauth://fixture'),
}));
const otp = jest.requireMock('otplib') as { verify: jest.Mock; generateURI: jest.Mock };

const enrollment = (overrides: Partial<TotpCredentialRecord> = {}): TotpCredentialRecord => ({
  id: 9,
  userId: 7,
  encryptedSecret: 'encrypted:TOTP-FIXTURE',
  enabledAt: null,
  pendingEncryptedSecret: null,
  ...overrides,
});

describe('TwoFactorService enrollment and login', () => {
  const totp = {
    find: jest.fn(),
    saveSetup: jest.fn(),
    savePendingSecret: jest.fn(),
    replaceSecret: jest.fn(),
    markEnabled: jest.fn(),
    remove: jest.fn(),
  } satisfies Record<keyof TotpStore, jest.Mock>;
  const settingRows = { findValue: jest.fn(), upsertValue: jest.fn(), remove: jest.fn() } satisfies Record<
    keyof SettingsRows,
    jest.Mock
  >;
  const settings = { getUrl: jest.fn().mockResolvedValue('https://workspace.test') };
  const encryption = {
    encrypt: jest.fn((secret: string) => `encrypted:${secret}`),
    decryptIfEncrypted: jest.fn().mockReturnValue('TOTP-FIXTURE'),
  };
  const metrics = { auth2faUsageTotal: { inc: jest.fn() } };
  const user = { id: 7, username: 'fixture', email: 'user@example.test' };
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  const origin = { actor: { id: 7, authenticationMethod: 'session' as const }, request: { ipAddress: '127.0.0.1' } };
  const recoveryStore = {
    getUserState: jest.fn(),
    setRecoveryPending: jest.fn(),
    findActiveAdminCode: jest.fn(),
    consumeAdminCode: jest.fn(),
  };
  const recoveryCodes = {
    generate: jest.fn(),
    count: jest.fn(),
    deleteAll: jest.fn(),
    consume: jest.fn(),
    hash: jest.fn((code: string) => `hash:${code}`),
  };
  const notices = {
    recoveryCodeUsed: jest.fn().mockResolvedValue(undefined),
    recoveryCompleted: jest.fn().mockResolvedValue(undefined),
    userWasReset: jest.fn().mockResolvedValue(undefined),
  };
  const sessions = { revokeAllUserSessions: jest.fn().mockResolvedValue(undefined) };
  const NEW_CODES = ['AAAAA-BBBBB', 'CCCCC-DDDDD'];
  let service: TwoFactorService;
  beforeEach(() => {
    jest.clearAllMocks();
    recoveryStore.getUserState.mockResolvedValue({ recoveryPending: false });
    recoveryCodes.generate.mockResolvedValue(NEW_CODES);
    recoveryCodes.count.mockResolvedValue(3);
    recoveryCodes.consume.mockResolvedValue(false);
    recoveryStore.findActiveAdminCode.mockResolvedValue(null);
    totp.find.mockReset();
    settingRows.findValue.mockReset();
    otp.verify.mockResolvedValue({ valid: true });
    service = new TwoFactorService(
      totp,
      settingRows,
      settings as unknown as SettingsService,
      encryption as unknown as EncryptionService,
      metrics as unknown as MetricsService,
      audit as never,
      recoveryStore as never,
      recoveryCodes as never,
      notices as never,
      sessions as never,
    );
  });

  it('stores an encrypted setup secret without enabling two-factor authentication prematurely', async () => {
    totp.find.mockResolvedValue(null);
    expect(await service.createSetup(user, origin)).toEqual({
      secret: 'TOTP-FIXTURE',
      otpauthUrl: 'otpauth://fixture',
    });
    expect(totp.saveSetup).toHaveBeenCalledWith(7, 'encrypted:TOTP-FIXTURE');
    expect(totp.markEnabled).not.toHaveBeenCalled();
    expect(otp.generateURI).toHaveBeenCalledWith({
      secret: 'TOTP-FIXTURE',
      label: 'user@example.test',
      issuer: 'Attraccess (workspace.test)',
      strategy: 'totp',
    });
  });

  it('refuses a new setup while two-factor authentication is enabled', async () => {
    totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
    await expect(service.createSetup(user, origin)).rejects.toThrow('TwoFactorAlreadyEnabled');
    expect(totp.saveSetup).not.toHaveBeenCalled();
  });

  it('enables only initialized factors after validating a normalized code', async () => {
    totp.find.mockResolvedValueOnce(null);
    await expect(service.enable(user, '123456', origin)).rejects.toThrow('TwoFactorNotInitialized');
    totp.find.mockResolvedValue(enrollment());
    otp.verify.mockResolvedValueOnce({ valid: false });
    await expect(service.enable(user, '000000', origin)).rejects.toThrow('TwoFactorInvalidCode');
    expect(totp.markEnabled).not.toHaveBeenCalled();
    await expect(service.enable(user, '123 456', origin)).resolves.toEqual({
      recoveryCodes: NEW_CODES,
      recoveryCompleted: false,
    });
    expect(otp.verify).toHaveBeenLastCalledWith({
      secret: 'TOTP-FIXTURE',
      token: '123456',
      strategy: 'totp',
      epochTolerance: 30,
    });
    expect(totp.markEnabled).toHaveBeenCalledWith(9, expect.any(Date));
    totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
    await expect(service.enable(user, '123456', origin)).rejects.toThrow('TwoFactorAlreadyEnabled');
  });

  it('requires and validates a code for enabled factors while allowing unconfigured users through this check', async () => {
    totp.find.mockResolvedValueOnce(null);
    await expect(service.assertTwoFactorForLogin(user, undefined)).resolves.toBeUndefined();
    totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
    await expect(service.assertTwoFactorForLogin(user, undefined)).rejects.toThrow('TwoFactorRequired');
    otp.verify.mockResolvedValueOnce(false);
    await expect(service.assertTwoFactorForLogin(user, '000000')).rejects.toThrow('TwoFactorInvalidCode');
    // otplib throws on a code that is not six digits
    otp.verify.mockRejectedValue(new Error('Token must be 6 digits'));
    for (const code of ['12345', '1234567', 'abcdef']) {
      await expect(service.assertTwoFactorForLogin(user, code)).rejects.toThrow('TwoFactorInvalidCode');
    }
    otp.verify.mockResolvedValue({ valid: true });
    await expect(service.assertTwoFactorForLogin(user, '123456')).resolves.toBeUndefined();
  });

  it('does not ask for a code while the enrollment is still pending', async () => {
    totp.find.mockResolvedValue(enrollment({ enabledAt: null }));
    await expect(service.assertTwoFactorForLogin(user, undefined)).resolves.toBeUndefined();
    expect(otp.verify).not.toHaveBeenCalled();
  });

  it('disables only enabled factors after successful verification', async () => {
    totp.find.mockResolvedValueOnce(null);
    await expect(service.disable(user, '123456', origin)).rejects.toThrow('TwoFactorNotEnabled');
    totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
    otp.verify.mockResolvedValueOnce({ valid: false });
    await expect(service.disable(user, '000000', origin)).rejects.toThrow('TwoFactorInvalidCode');
    expect(totp.remove).not.toHaveBeenCalled();
    await service.disable(user, '123456', origin);
    expect(totp.remove).toHaveBeenCalledWith(9);
    expect(recoveryCodes.deleteAll).toHaveBeenCalledWith(7);
    expect(recoveryStore.setRecoveryPending).toHaveBeenCalledWith(7, false);
    expect(metrics.auth2faUsageTotal.inc).toHaveBeenCalledWith({ action: 'disable' });
  });

  it('reports the stored policy and falls back to optional for unknown values', async () => {
    totp.find.mockResolvedValue(null);
    settingRows.findValue.mockResolvedValueOnce(TwoFactorPolicy.REQUIRED_FOR_ALL);
    await expect(service.getStatus(user)).resolves.toEqual({
      enabled: false,
      required: true,
      policy: TwoFactorPolicy.REQUIRED_FOR_ALL,
      recoveryRequired: false,
      recoveryCodesRemaining: 3,
    });
    expect(settingRows.findValue).toHaveBeenCalledWith('auth', 'two_factor_policy');
    settingRows.findValue.mockResolvedValueOnce('nonsense');
    await expect(service.getPolicy()).resolves.toBe(TwoFactorPolicy.OPTIONAL);
    await service.setPolicy(TwoFactorPolicy.REQUIRED_FOR_PRIVILEGED, {} as never);
    expect(settingRows.upsertValue).toHaveBeenCalledWith('auth', 'two_factor_policy', 'required_for_privileged');
  });

  it('never returns the stored secret from the status', async () => {
    totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
    settingRows.findValue.mockResolvedValue(null);
    const status = await service.getStatus(user);
    expect(JSON.stringify(status)).not.toContain('TOTP-FIXTURE');
    expect(status).toEqual({
      enabled: true,
      required: false,
      policy: TwoFactorPolicy.OPTIONAL,
      recoveryRequired: false,
      recoveryCodesRemaining: 3,
    });
  });

  it.each([
    [['resources.read', 'resources.update'], false],
    // plugin-declared keys are outside resources.*, so their holders count as privileged (ATT-1003)
    [['resources.read', 'matter.devices.read'], true],
  ])('treats a user holding %j as privileged: %s', (permissions, privileged) => {
    const holder = { ...user, effectivePermissions: new Set(permissions) } as unknown as TwoFactorUser;
    const policyCheck = service as unknown as {
      isPolicyRequiredForUser(policy: TwoFactorPolicy, user: TwoFactorUser): boolean;
    };
    expect(policyCheck.isPolicyRequiredForUser(TwoFactorPolicy.REQUIRED_FOR_PRIVILEGED, holder)).toBe(privileged);
  });
  describe('recovery codes', () => {
    beforeEach(() => totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() })));

    it('spends a self-service code at sign-in, audits it and tells the user how many are left', async () => {
      recoveryCodes.consume.mockResolvedValueOnce(true);
      await expect(service.assertTwoFactorForLogin(user, undefined, 'abcde-fghjk', origin)).resolves.toBeUndefined();
      expect(recoveryCodes.consume).toHaveBeenCalledWith(7, 'abcde-fghjk');
      expect(recoveryCodes.count).toHaveBeenCalledWith(7);
      expect(notices.recoveryCodeUsed).toHaveBeenCalledWith(7, 3);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.two_factor_recovery_code_used' }),
      );
      expect(otp.verify).not.toHaveBeenCalled();
    });

    it('refuses an unknown, malformed or already used recovery code', async () => {
      await expect(service.assertTwoFactorForLogin(user, undefined, 'ABCDE-FGHJK', origin)).rejects.toThrow(
        'TwoFactorInvalidCode',
      );
      await expect(service.assertTwoFactorForLogin(user, undefined, 'short', origin)).rejects.toThrow(
        'TwoFactorInvalidCode',
      );
      expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
    });

    it('redeems an admin code once: ends all sessions and leaves the account in recovery', async () => {
      recoveryStore.findActiveAdminCode.mockResolvedValue({
        userId: 7,
        issuerId: 3,
        issuedAt: new Date(),
        expiresAt: new Date(),
      });
      recoveryStore.consumeAdminCode.mockResolvedValue(true);
      await expect(service.assertTwoFactorForLogin(user, undefined, 'ABCDE-FGHJK', origin)).resolves.toBeUndefined();
      expect(recoveryStore.consumeAdminCode).toHaveBeenCalledWith(7, 'hash:ABCDEFGHJK', expect.any(Date));
      expect(recoveryStore.setRecoveryPending).toHaveBeenCalledWith(7, true);
      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(7);
      expect(notices.userWasReset).not.toHaveBeenCalled();
    });

    it('tells the user about a reset by the server CLI when its code is redeemed', async () => {
      const issuedAt = new Date();
      recoveryStore.findActiveAdminCode.mockResolvedValue({ userId: 7, issuerId: null, issuedAt, expiresAt: issuedAt });
      recoveryStore.consumeAdminCode.mockResolvedValue(true);
      await service.assertTwoFactorForLogin(user, undefined, 'ABCDE-FGHJK', origin);
      expect(notices.userWasReset).toHaveBeenCalledWith(7, null, issuedAt);
    });

    it('refuses an admin code that was spent meanwhile', async () => {
      recoveryStore.findActiveAdminCode.mockResolvedValue({
        userId: 7,
        issuerId: 3,
        issuedAt: new Date(),
        expiresAt: new Date(),
      });
      recoveryStore.consumeAdminCode.mockResolvedValue(false);
      await expect(service.assertTwoFactorForLogin(user, undefined, 'ABCDE-FGHJK', origin)).rejects.toThrow(
        'TwoFactorInvalidCode',
      );
      expect(recoveryStore.setRecoveryPending).not.toHaveBeenCalled();
    });

    it('regenerates the codes only after a valid authenticator code', async () => {
      otp.verify.mockResolvedValueOnce({ valid: false });
      await expect(service.regenerateRecoveryCodes(user, '000000', origin)).rejects.toThrow('TwoFactorInvalidCode');
      expect(recoveryCodes.generate).not.toHaveBeenCalled();
      await expect(service.regenerateRecoveryCodes(user, '123456', origin)).resolves.toEqual(NEW_CODES);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.two_factor_recovery_codes_generated' }),
      );
    });
  });

  describe('recovery session', () => {
    const recovering = () => recoveryStore.getUserState.mockResolvedValue({ recoveryPending: true });

    it('gates the account until a new authenticator app is confirmed', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
      settingRows.findValue.mockResolvedValue(undefined);
      recovering();
      await expect(service.getGateStatus(user)).resolves.toMatchObject({ enabled: true, recoveryRequired: true });
    });

    it('keeps the old authenticator app and stores the new secret next to it', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
      recovering();
      await service.createSetup(user, origin);
      expect(totp.savePendingSecret).toHaveBeenCalledWith(9, 'encrypted:TOTP-FIXTURE');
      expect(totp.saveSetup).not.toHaveBeenCalled();
    });

    it('replaces the old app, issues new codes, ends all sessions and clears the gate when the new app is confirmed', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date(), pendingEncryptedSecret: 'encrypted:NEW' }));
      recovering();
      await expect(service.enable(user, '123456', origin)).resolves.toEqual({
        recoveryCodes: NEW_CODES,
        recoveryCompleted: true,
      });
      expect(totp.replaceSecret).toHaveBeenCalledWith(9, 'encrypted:NEW', expect.any(Date));
      expect(recoveryStore.setRecoveryPending).toHaveBeenCalledWith(7, false);
      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(7);
      expect(notices.recoveryCompleted).toHaveBeenCalledWith(7);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.two_factor_recovery_completed' }),
      );
    });

    it('checks sign-ins against the old app until the new one is confirmed', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date(), pendingEncryptedSecret: 'encrypted:NEW' }));
      recovering();
      await expect(service.assertTwoFactorForLogin(user, '123456')).resolves.toBeUndefined();
      expect(encryption.decryptIfEncrypted).toHaveBeenCalledWith('encrypted:TOTP-FIXTURE');
      expect(encryption.decryptIfEncrypted).not.toHaveBeenCalledWith('encrypted:NEW');
    });

    it('ends an open recovery when the user signs in with the old app: old app stays, every session ends', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date(), pendingEncryptedSecret: 'encrypted:NEW' }));
      recovering();
      await service.assertTwoFactorForLogin(user, '123456');
      expect(recoveryStore.setRecoveryPending).toHaveBeenCalledWith(7, false);
      expect(totp.savePendingSecret).toHaveBeenCalledWith(9, null);
      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(7);
      expect(totp.replaceSecret).not.toHaveBeenCalled();
    });

    it('ends an open recovery when the user signs in with a self-service recovery code', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
      recovering();
      recoveryCodes.consume.mockResolvedValueOnce(true);
      await service.assertTwoFactorForLogin(user, undefined, 'ABCDE-FGHJK', origin);
      expect(recoveryStore.setRecoveryPending).toHaveBeenCalledWith(7, false);
      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(7);
    });

    it('leaves the recovery and sessions alone on a failed or an ordinary sign-in', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
      recovering();
      otp.verify.mockResolvedValueOnce({ valid: false });
      await expect(service.assertTwoFactorForLogin(user, '000000')).rejects.toThrow('TwoFactorInvalidCode');
      recoveryStore.getUserState.mockResolvedValue({ recoveryPending: false });
      await service.assertTwoFactorForLogin(user, '123456');
      expect(recoveryStore.setRecoveryPending).not.toHaveBeenCalled();
      expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
    });

    it('confirms the new app even when the completion notice hangs', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date(), pendingEncryptedSecret: 'encrypted:NEW' }));
      recovering();
      notices.recoveryCompleted.mockReturnValueOnce(new Promise(() => undefined));
      await expect(service.enable(user, '123456', origin)).resolves.toMatchObject({ recoveryCompleted: true });
    });

    it('leaves the old app in place when the new code is wrong', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date(), pendingEncryptedSecret: 'encrypted:NEW' }));
      recovering();
      otp.verify.mockResolvedValueOnce({ valid: false });
      await expect(service.enable(user, '000000', origin)).rejects.toThrow('TwoFactorInvalidCode');
      expect(totp.replaceSecret).not.toHaveBeenCalled();
      expect(recoveryStore.setRecoveryPending).not.toHaveBeenCalled();
    });
  });

  describe('changing the policy', () => {
    it('audits the old and the new policy', async () => {
      settingRows.findValue.mockResolvedValue(TwoFactorPolicy.OPTIONAL);
      await service.setPolicy(TwoFactorPolicy.REQUIRED_FOR_ALL, origin);
      const [event] = audit.record.mock.calls[0];
      expect(event).toMatchObject({
        action: 'identity.two_factor_policy_updated',
        actor: origin.actor,
        subject: { type: 'identity.two_factor_policy' },
        details: {
          before: JSON.stringify({ twoFactorPolicy: 'optional' }),
          after: JSON.stringify({ twoFactorPolicy: 'required_for_all' }),
        },
      });
    });

    it('audits nothing when the policy stays the same', async () => {
      settingRows.findValue.mockResolvedValue(TwoFactorPolicy.REQUIRED_FOR_ALL);
      await service.setPolicy(TwoFactorPolicy.REQUIRED_FOR_ALL, origin);
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('checking the code of someone signed in', () => {
    it('needs no code without an authenticator app', async () => {
      totp.find.mockResolvedValue(null);
      await expect(service.checkCode(7, undefined)).resolves.toBe('not_enabled');
      totp.find.mockResolvedValue(enrollment());
      await expect(service.checkCode(7, undefined)).resolves.toBe('not_enabled');
    });

    it('accepts authenticator codes only, never a recovery code', async () => {
      totp.find.mockResolvedValue(enrollment({ enabledAt: new Date() }));
      await expect(service.checkCode(7, undefined)).resolves.toBe('missing');
      await expect(service.checkCode(7, ' ')).resolves.toBe('missing');
      await expect(service.checkCode(7, '123 456')).resolves.toBe('valid');
      await expect(service.checkCode(7, NEW_CODES[0])).resolves.toBe('invalid');
      otp.verify.mockResolvedValueOnce({ valid: false });
      await expect(service.checkCode(7, '000000')).resolves.toBe('invalid');
      expect(recoveryCodes.consume).not.toHaveBeenCalled();
      expect(recoveryStore.consumeAdminCode).not.toHaveBeenCalled();
    });
  });
});
