import { ConflictException, ForbiddenException } from '@nestjs/common';
import { UserNotFoundException } from '../../../exceptions/user.notFound.exception';
import { AccountLockedException } from '../../rate-limiting/exceptions';
import { CurrentPasswordCheckService } from './current-password-check.service';

describe('CurrentPasswordCheckService', () => {
  const origin = { actor: { id: 7, authenticationMethod: 'session' as const }, request: { ipAddress: '192.0.2.7' } };
  const user = { id: 7 };
  const change = jest.fn();
  const users = { findOne: jest.fn(), isSSOUser: jest.fn() };
  const auth = { hasLocalPassword: jest.fn(), validateAuthenticationDetails: jest.fn() };
  const twoFactor = { checkCode: jest.fn() };
  const bruteForce = {
    runAccountAttempt: jest.fn(),
    assertAccountAllowed: jest.fn(),
    recordAccountFailure: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new CurrentPasswordCheckService(
    users as never,
    auth as never,
    twoFactor as never,
    bruteForce as never,
    audit as never,
  );
  const run = (proof = {}) => service.run(7, { currentPassword: 'old-secret', ...proof }, origin, change);

  beforeEach(() => {
    jest.resetAllMocks();
    users.findOne.mockResolvedValue(user);
    users.isSSOUser.mockResolvedValue(false);
    auth.hasLocalPassword.mockResolvedValue(true);
    auth.validateAuthenticationDetails.mockResolvedValue(true);
    twoFactor.checkCode.mockResolvedValue('not_enabled');
    bruteForce.runAccountAttempt.mockImplementation((_id: number, attempt: () => unknown) => attempt());
    change.mockResolvedValue('changed');
  });

  const expectRefusal = (reason: string, failures: number) => {
    expect(change).not.toHaveBeenCalled();
    expect(bruteForce.recordAccountFailure).toHaveBeenCalledTimes(failures);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'identity.identity_check',
        outcome: 'failed',
        details: { method: 'password', reason },
      }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('secret');
  };

  it('runs the change inside the account attempt once the password matches', async () => {
    await expect(run()).resolves.toBe('changed');
    expect(bruteForce.runAccountAttempt).toHaveBeenCalledWith(7, expect.any(Function));
    expect(change).toHaveBeenCalledWith(user);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('counts a wrong password as a failure and answers 403', async () => {
    auth.validateAuthenticationDetails.mockResolvedValue(false);
    await expect(run()).rejects.toThrow(new ForbiddenException('CurrentPasswordInvalid'));
    expectRefusal('invalid_credentials', 1);
    expect(twoFactor.checkCode).not.toHaveBeenCalled();
  });

  it.each([undefined, ''])('refuses a missing password (%p) without counting it', async (currentPassword) => {
    await expect(run({ currentPassword })).rejects.toThrow(new ForbiddenException('CurrentPasswordInvalid'));
    expectRefusal('invalid_input', 0);
  });

  it('asks for a missing authenticator code without counting it', async () => {
    twoFactor.checkCode.mockResolvedValue('missing');
    await expect(run()).rejects.toThrow(new ForbiddenException('TwoFactorRequired'));
    expectRefusal('two_factor_required', 0);
  });

  it('counts a wrong authenticator code as a failure', async () => {
    twoFactor.checkCode.mockResolvedValue('invalid');
    await expect(run({ twoFactorCode: '000000' })).rejects.toThrow(new ForbiddenException('TwoFactorInvalidCode'));
    expect(twoFactor.checkCode).toHaveBeenCalledWith(7, '000000');
    expectRefusal('two_factor_invalid', 1);
  });

  it('refuses a locked account before it looks at the password', async () => {
    const locked = new AccountLockedException(60);
    bruteForce.assertAccountAllowed.mockRejectedValue(locked);
    await expect(run()).rejects.toBe(locked);
    expectRefusal('account_locked', 0);
    expect(auth.validateAuthenticationDetails).not.toHaveBeenCalled();
  });

  it('refuses SSO users and points accounts without a password to a different way', async () => {
    users.isSSOUser.mockResolvedValueOnce(true);
    await expect(run()).rejects.toThrow('You cannot change the password of an SSO user');
    auth.hasLocalPassword.mockResolvedValue(false);
    await expect(run()).rejects.toThrow(new ConflictException('NoLocalPassword'));
    users.findOne.mockResolvedValue(null);
    await expect(run()).rejects.toThrow(UserNotFoundException);
    expect(change).not.toHaveBeenCalled();
    expect(bruteForce.recordAccountFailure).not.toHaveBeenCalled();
  });

  it('does not count a failing change, such as a weak new password, against the account', async () => {
    change.mockRejectedValue(new Error('PasswordTooWeak'));
    await expect(run()).rejects.toThrow('PasswordTooWeak');
    expect(bruteForce.recordAccountFailure).not.toHaveBeenCalled();
  });
});
