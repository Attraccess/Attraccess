import { Test } from '@nestjs/testing';
import { InternalServerErrorException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { LoginRateLimitGuard } from './login.rate-limit.guard';
import { BruteForceProtectionService } from './brute-force.service';
import { UsersService } from '../users/users.service';
import { AuthAuditLogger } from './auth-audit.logger';
import { UserDisabledException } from '../auth/errors/userDisabled.exception';
import { UserEmailNotVerifiedException } from '../auth/errors/userEmailNotVerified.exception';
import { AccountLockedException, TooManyAuthAttemptsException } from './exceptions';

describe('login guard authentication and audit boundaries', () => {
  const protection = {
    assertIpAllowed: jest.fn(),
    assertAccountAllowed: jest.fn(),
    recordFailure: jest.fn(),
    recordSuccess: jest.fn(),
    runAccountAttempt: jest.fn(),
  };
  const users = { findByLoginIdentifier: jest.fn() };
  const audit = { log: jest.fn() };
  let guard: LoginRateLimitGuard;
  let authenticate: jest.SpyInstance;
  const request = { ip: '192.0.2.10', body: { username: ' alice ' }, user: { id: 7, username: 'alice' } };
  const response = { setHeader: jest.fn() };
  const context = new ExecutionContextHost([request, response]);

  beforeEach(async () => {
    jest.resetAllMocks();
    protection.runAccountAttempt.mockImplementation((_userId, attempt) => attempt());
    request.body.username = ' alice ';
    users.findByLoginIdentifier.mockResolvedValue({ id: 7, username: 'alice' });
    authenticate = jest
      .spyOn(Object.getPrototypeOf(LoginRateLimitGuard.prototype), 'canActivate')
      .mockResolvedValue(true);
    const module = await Test.createTestingModule({
      providers: [
        LoginRateLimitGuard,
        { provide: BruteForceProtectionService, useValue: protection },
        { provide: UsersService, useValue: users },
        { provide: AuthAuditLogger, useValue: audit },
      ],
    }).compile();
    guard = module.get(LoginRateLimitGuard);
  });
  afterEach(() => jest.restoreAllMocks());

  it('checks IP and account before authenticating and records the authenticated identity', async () => {
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(protection.assertIpAllowed).toHaveBeenCalledWith('login', '192.0.2.10', 'alice');
    expect(protection.assertAccountAllowed).toHaveBeenCalledWith({ id: 7, username: 'alice' });
    expect(protection.recordSuccess).toHaveBeenCalledWith('login', '192.0.2.10', 7, 'alice');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'success', userId: 7 }));
    expect(protection.assertAccountAllowed.mock.invocationCallOrder[0]).toBeLessThan(
      authenticate.mock.invocationCallOrder[0],
    );
  });
  it.each([
    ['assertIpAllowed', new TooManyAuthAttemptsException(12), 'rate_limited'],
    ['assertAccountAllowed', new AccountLockedException(45), 'account_locked'],
  ] as const)('blocks authentication when %s rejects', async (method, error, outcome) => {
    protection[method].mockRejectedValue(error);
    await expect(guard.canActivate(context)).rejects.toBe(error);
    expect(authenticate).not.toHaveBeenCalled();
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', String(error.retryAfterSeconds));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ outcome }));
    expect(protection.recordSuccess).not.toHaveBeenCalled();
  });
  it.each([
    [new UnauthorizedException(), 'invalid_credentials'],
    [new UnauthorizedException('TwoFactorInvalidCode'), 'two_factor_invalid'],
    [new UserEmailNotVerifiedException(), 'email_not_verified'],
    [new UserDisabledException(), 'account_disabled'],
    [new AccountLockedException(5), 'account_locked'],
    [new TooManyAuthAttemptsException(5), 'rate_limited'],
  ])('records failed authentication without swallowing the original failure', async (error, outcome) => {
    authenticate.mockRejectedValue(error);
    await expect(guard.canActivate(context)).rejects.toBe(error);
    expect(protection.recordFailure).toHaveBeenCalledWith('login', '192.0.2.10', 7, 'alice');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ outcome, userId: 7 }));
    expect(protection.recordSuccess).not.toHaveBeenCalled();
  });
  it.each([
    'unexpected failure',
    new Error('Connection terminated unexpectedly'),
    new InternalServerErrorException(),
    new ServiceUnavailableException(),
  ])('does not count a failure of the server (%s)', async (error) => {
    authenticate.mockRejectedValue(error);
    await expect(guard.canActivate(context)).rejects.toBe(error);
    expect(protection.recordFailure).not.toHaveBeenCalled();
    expect(protection.recordSuccess).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'dependency_failure', userId: 7 }));
  });
  it('audits the code challenge without incrementing or clearing counters', async () => {
    const challenge = new UnauthorizedException('TwoFactorRequired');
    authenticate.mockRejectedValue(challenge);
    await expect(guard.canActivate(context)).rejects.toBe(challenge);
    expect(protection.recordFailure).not.toHaveBeenCalled();
    expect(protection.recordSuccess).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'two_factor_required', userId: 7 }));
  });
  it('blocks email login using the same account lockout', async () => {
    request.body.username = ' alice@example.com ';
    protection.assertAccountAllowed.mockRejectedValue(new AccountLockedException(45));
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(AccountLockedException);
    expect(users.findByLoginIdentifier).toHaveBeenCalledWith('alice@example.com');
    expect(protection.assertAccountAllowed).toHaveBeenCalledWith({ id: 7, username: 'alice' });
    expect(authenticate).not.toHaveBeenCalled();
  });
  it('counts invalid codes submitted with email against the resolved account', async () => {
    request.body.username = 'alice@example.com';
    authenticate.mockRejectedValue(new UnauthorizedException('TwoFactorInvalidCode'));
    await expect(guard.canActivate(context)).rejects.toThrow('TwoFactorInvalidCode');
    expect(protection.recordFailure).toHaveBeenCalledWith('login', '192.0.2.10', 7, 'alice@example.com');
  });
  it('keeps unknown users in the IP bucket and still performs authentication', async () => {
    users.findByLoginIdentifier.mockResolvedValue(null);
    authenticate.mockRejectedValue(new UnauthorizedException());
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(protection.assertAccountAllowed).not.toHaveBeenCalled();
    expect(protection.recordFailure).toHaveBeenCalledWith('login', '192.0.2.10', null, 'alice');
  });
  it('stops when the database rejects the login name, as invalid input', async () => {
    const error = Object.assign(new Error('invalid byte sequence for encoding "UTF8"'), { code: '22021' });
    users.findByLoginIdentifier.mockRejectedValue(error);
    await expect(guard.canActivate(context)).rejects.toBe(error);
    expect(authenticate).not.toHaveBeenCalled();
    expect(protection.recordFailure).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'invalid_input' }));
  });
  it('stops when the account cannot be looked up, without authenticating or counting', async () => {
    const error = new Error('Connection terminated unexpectedly');
    users.findByLoginIdentifier.mockRejectedValue(error);
    await expect(guard.canActivate(context)).rejects.toBe(error);
    expect(authenticate).not.toHaveBeenCalled();
    expect(protection.recordFailure).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'dependency_failure', username: 'alice', ip: '192.0.2.10' }),
    );
  });
});
