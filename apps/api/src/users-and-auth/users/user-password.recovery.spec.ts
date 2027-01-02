import { ForbiddenException, Logger } from '@nestjs/common';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { MailboxLimitReachedException } from '../rate-limiting/exceptions';
import { RECOVERY_CHAIN_BLOCK_MS } from '../auth/two-factor-recovery/recovery-constants';
import { UserPasswordService } from './user-password.service';

const DAY = 24 * 3_600_000;
const user = {
  id: 7,
  username: 'sam',
  email: 'sam@example.test',
  passwordResetToken: 'hashed-raw-token',
  passwordResetTokenExpiresAt: new Date(Date.now() + 3_600_000),
};

describe('UserPasswordService two-factor recovery rules (ATT-1471)', () => {
  const usersService = {
    findOne: jest.fn(),
    isSSOUser: jest.fn(),
    consumePasswordResetToken: jest.fn(),
  };
  const authService = {
    generatePasswordResetToken: jest.fn(),
    changePassword: jest.fn(),
    notifyPasswordChanged: jest.fn(),
  };
  const emailService = {
    sendPasswordResetEmail: jest.fn(),
    sendSsoAccessRemovedEmail: jest.fn(),
    assertSmtpConfigured: jest.fn(),
  };
  const tokenHash = { hashToken: jest.fn((token: string) => `hashed-${token}`) };
  const policy = { validate: jest.fn(), resolveRole: jest.fn() };
  const recoveryStore = {
    getUserState: jest.fn(),
    markPasswordResetByEmail: jest.fn().mockResolvedValue(undefined),
    markPasswordSetByAdmin: jest.fn().mockResolvedValue(undefined),
  };
  const notices = { passwordResetBlocked: jest.fn().mockResolvedValue(undefined) };
  const mailLimits = { countMail: jest.fn(), forget: jest.fn() };
  let lockHeld = false;
  const bruteForce = {
    runAccountAttempt: jest.fn(async (_userId: number, attempt: () => Promise<unknown>) => {
      lockHeld = true;
      try {
        return await attempt();
      } finally {
        lockHeld = false;
      }
    }),
  };
  const service = new UserPasswordService(
    usersService as never,
    authService as never,
    emailService as never,
    tokenHash as never,
    policy as never,
    recoveryStore as never,
    notices as never,
    mailLimits as never,
    bruteForce as never,
  );
  /** The request is answered first; this waits for the work behind it. */
  const requestReset = async (email: string) => {
    await service.requestPasswordReset(email);
    await service.mailRequests.settled();
  };
  const state = (adminCodeIssuedAt: Date | null) => ({
    passwordResetByEmailAt: null,
    passwordSetByAdminAt: null,
    adminCodeIssuedAt,
    recoveryPending: false,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    usersService.findOne.mockResolvedValue({ ...user, passwordResetToken: 'hashed-raw-token' });
    usersService.isSSOUser.mockResolvedValue(false);
    emailService.sendSsoAccessRemovedEmail.mockReset();
    usersService.consumePasswordResetToken.mockResolvedValue(true);
    authService.generatePasswordResetToken.mockResolvedValue('raw-token');
    authService.changePassword.mockResolvedValue(undefined);
    authService.notifyPasswordChanged.mockResolvedValue(undefined);
    tokenHash.hashToken.mockImplementation((token: string) => `hashed-${token}`);
    policy.validate.mockResolvedValue({ ok: true });
    recoveryStore.getUserState.mockResolvedValue(state(null));
    mailLimits.countMail.mockImplementation((_kind, _email, send: () => Promise<void>) => send());
  });

  describe('telling a user that their SSO sign-in was removed', () => {
    const notify = async () => {
      service.notifySsoAccessRemoved([7]);
      await service.mailRequests.settled();
    };

    it('sends the link when no administrator recovery is recent', async () => {
      await notify();

      expect(emailService.sendSsoAccessRemovedEmail).toHaveBeenCalledWith(
        expect.objectContaining({ id: 7 }),
        'raw-token',
      );
    });

    it('sends only the notice for 7 days after a recovery', async () => {
      const issuedAt = new Date(Date.now() - 2 * DAY);
      recoveryStore.getUserState.mockResolvedValue(state(issuedAt));

      await notify();

      expect(notices.passwordResetBlocked).toHaveBeenCalledWith(
        expect.objectContaining({ id: 7 }),
        new Date(issuedAt.getTime() + RECOVERY_CHAIN_BLOCK_MS),
      );
      expect(authService.generatePasswordResetToken).not.toHaveBeenCalled();
      expect(emailService.sendSsoAccessRemovedEmail).not.toHaveBeenCalled();
    });

    it('does nothing without mail settings, and reports settings it cannot read', async () => {
      const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      emailService.assertSmtpConfigured.mockRejectedValueOnce(new Error('SMTP configuration not set'));
      await notify();
      expect(logged).not.toHaveBeenCalled();

      emailService.assertSmtpConfigured.mockRejectedValueOnce(new Error('timeout exceeded when trying to connect'));
      await expect(service.isMailConfigured()).rejects.toThrow('timeout');
      emailService.assertSmtpConfigured.mockRejectedValueOnce(new Error('timeout exceeded when trying to connect'));
      await notify();

      expect(logged).toHaveBeenCalledTimes(1);
      expect(emailService.sendSsoAccessRemovedEmail).not.toHaveBeenCalled();
      logged.mockRestore();
    });

    it('keeps the order of the links to one address, without holding up users of another deletion', async () => {
      let finish!: () => void;
      const held = new Promise<void>((resolve) => (finish = resolve));
      emailService.sendSsoAccessRemovedEmail.mockImplementation(async ({ id }: { id: number }) => {
        if (id === 1) await held;
      });
      usersService.findOne.mockImplementation(async ({ id }: { id?: number }) => ({
        ...user,
        id: id ?? 1,
        email: `user-${id ?? 1}@example.test`,
      }));
      const sentTo = () => emailService.sendSsoAccessRemovedEmail.mock.calls.map(([to]) => to.id);
      const soon = () => new Promise((resolve) => setTimeout(resolve, 20));

      service.notifySsoAccessRemoved([1, 2]);
      await soon();
      service.notifySsoAccessRemoved([9]);
      await service.requestPasswordReset('user-1@example.test');
      await soon();

      expect(sentTo()).toEqual([1, 9]);
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
      finish();
      await service.mailRequests.settled();
      expect(sentTo()).toEqual([1, 9, 2]);
      expect(emailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    });
  });

  describe('requesting a reset link', () => {
    it('sends the link when no administrator recovery is recent', async () => {
      await requestReset('sam@example.test');

      expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), 'raw-token');
      expect(notices.passwordResetBlocked).not.toHaveBeenCalled();
    });

    it('sends the link again once the 7 days are over', async () => {
      recoveryStore.getUserState.mockResolvedValue(state(new Date(Date.now() - RECOVERY_CHAIN_BLOCK_MS - 1000)));

      await requestReset('sam@example.test');

      expect(emailService.sendPasswordResetEmail).toHaveBeenCalled();
    });

    it('answers like any other request for 7 days after a recovery: no link, no token, a notice instead', async () => {
      const issuedAt = new Date(Date.now() - 2 * DAY);
      recoveryStore.getUserState.mockResolvedValue(state(issuedAt));

      await expect(requestReset('sam@example.test')).resolves.toBeUndefined();

      expect(authService.generatePasswordResetToken).not.toHaveBeenCalled();
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
      expect(notices.passwordResetBlocked).toHaveBeenCalledWith(
        expect.objectContaining({ id: 7 }),
        new Date(issuedAt.getTime() + RECOVERY_CHAIN_BLOCK_MS),
      );
    });

    it('answers the same for an unknown address, without asking about recoveries', async () => {
      usersService.findOne.mockResolvedValue(null);

      await expect(requestReset('nobody@example.test')).resolves.toBeUndefined();

      expect(recoveryStore.getUserState).not.toHaveBeenCalled();
      expect(notices.passwordResetBlocked).not.toHaveBeenCalled();
    });

    it('answers the same for an SSO user: no token, no mail and no blocked notice', async () => {
      recoveryStore.getUserState.mockResolvedValue(state(new Date()));
      usersService.isSSOUser.mockResolvedValue(true);

      await expect(requestReset('sam@example.test')).resolves.toBeUndefined();

      expect(authService.generatePasswordResetToken).not.toHaveBeenCalled();
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
      expect(notices.passwordResetBlocked).not.toHaveBeenCalled();
      expect(mailLimits.countMail).not.toHaveBeenCalled();
    });

    it('sends nothing when the license check behind the SSO link fails, and answers the same', async () => {
      const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      usersService.isSSOUser.mockRejectedValue(new Error('database down'));

      await expect(requestReset('sam@example.test')).resolves.toBeUndefined();

      expect(authService.generatePasswordResetToken).not.toHaveBeenCalled();
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
      expect(notices.passwordResetBlocked).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledTimes(1);
      logged.mockRestore();
    });

    it('counts the blocked notice like a reset mail', async () => {
      recoveryStore.getUserState.mockResolvedValue(state(new Date()));

      await requestReset('sam@example.test');

      expect(mailLimits.countMail).toHaveBeenCalledWith('passwordReset', 'sam@example.test', expect.any(Function));
      notices.passwordResetBlocked.mockClear();
      mailLimits.countMail.mockRejectedValue(new MailboxLimitReachedException(60));
      await requestReset('sam@example.test');
      expect(notices.passwordResetBlocked).not.toHaveBeenCalled();
    });
  });

  describe('redeeming a reset token', () => {
    const body = { token: 'raw-token', password: 'Correct-Horse-9!battery' };

    it('refuses a token that was valid when issued, while the 7 days run, and changes nothing', async () => {
      recoveryStore.getUserState.mockResolvedValue(state(new Date(Date.now() - DAY)));

      await expect(service.changePasswordViaResetToken(7, body)).rejects.toThrow(
        new ForbiddenException('PasswordResetBlockedAfterTwoFactorRecovery'),
      );

      expect(usersService.consumePasswordResetToken).not.toHaveBeenCalled();
      expect(authService.changePassword).not.toHaveBeenCalled();
      expect(recoveryStore.markPasswordResetByEmail).not.toHaveBeenCalled();
    });

    it('answers a wrong token with the usual refusal during the 7 days, so recoveries cannot be probed', async () => {
      recoveryStore.getUserState.mockResolvedValue(state(new Date(Date.now() - DAY)));

      await expect(service.changePasswordViaResetToken(7, { ...body, token: 'guess' })).rejects.toThrow(
        new ForbiddenException('Invalid token'),
      );
      expect(recoveryStore.getUserState).not.toHaveBeenCalled();
    });

    it('keeps the password and the link when the license check behind the SSO link fails', async () => {
      usersService.isSSOUser.mockRejectedValue(new Error('database down'));

      await expect(service.changePasswordViaResetToken(7, body)).rejects.toThrow('database down');
      await expect(service.checkPasswordResetToken(7, body.token)).rejects.toThrow('database down');

      expect(usersService.consumePasswordResetToken).not.toHaveBeenCalled();
      expect(recoveryStore.markPasswordResetByEmail).not.toHaveBeenCalled();
      expect(authService.changePassword).not.toHaveBeenCalled();
    });

    it('records the reset by email so an administrator recovery has to wait 7 days', async () => {
      await service.changePasswordViaResetToken(7, body);

      expect(authService.changePassword).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), body.password, {
        onReplaced: undefined,
      });
      expect(recoveryStore.markPasswordResetByEmail).toHaveBeenCalledWith(7, expect.any(Date));
      expect(mailLimits.forget).toHaveBeenCalledWith('passwordReset', 'sam@example.test');
    });

    it('records it even when changing the password fails afterwards', async () => {
      authService.changePassword.mockRejectedValue(new Error('database down'));

      await expect(service.changePasswordViaResetToken(7, body)).rejects.toThrow('database down');

      expect(recoveryStore.markPasswordResetByEmail).toHaveBeenCalledWith(7, expect.any(Date));
      expect(authService.notifyPasswordChanged).not.toHaveBeenCalled();
    });

    it('answers without waiting for the password-changed email', async () => {
      authService.notifyPasswordChanged.mockReturnValue(new Promise(() => undefined));

      await expect(service.changePasswordViaResetToken(7, body)).resolves.toBeUndefined();

      expect(authService.notifyPasswordChanged).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
    });

    it('records nothing when the token is wrong or already spent', async () => {
      await expect(service.changePasswordViaResetToken(7, { ...body, token: 'wrong' })).rejects.toThrow(
        'Invalid token',
      );
      usersService.consumePasswordResetToken.mockResolvedValue(false);
      await expect(service.changePasswordViaResetToken(7, body)).rejects.toThrow('Invalid token');

      expect(recoveryStore.markPasswordResetByEmail).not.toHaveBeenCalled();
      expect(mailLimits.forget).not.toHaveBeenCalled();
    });
  });

  describe('setting a password', () => {
    const body = { password: 'Correct-Horse-9!battery' };

    it('limits a recovery to the method in person for 7 days after an administrator set the password', async () => {
      await service.setUserPassword(7, body as never);

      expect(recoveryStore.markPasswordSetByAdmin).toHaveBeenCalledWith(7, expect.any(Date));
    });

    it('records it even when the password-changed email fails afterwards', async () => {
      authService.notifyPasswordChanged.mockRejectedValue(new Error('SMTP down'));

      await expect(service.setUserPassword(7, body as never)).rejects.toThrow('SMTP down');

      expect(recoveryStore.markPasswordSetByAdmin).toHaveBeenCalledWith(7, expect.any(Date));
    });

    it('still lets an administrator set a password during the 7 days after a recovery', async () => {
      recoveryStore.getUserState.mockResolvedValue(state(new Date(Date.now() - DAY)));

      await service.setUserPassword(7, body as never);

      expect(authService.changePassword).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), body.password, {
        onReplaced: undefined,
      });
    });

    it('does not limit anything when users change their own password', async () => {
      const options = { keepSessionId: 'session-1' };
      await service.changeOwnPassword(user as never, body.password, options);

      expect(authService.changePassword).toHaveBeenCalledWith(user, body.password, options);
      expect(recoveryStore.markPasswordSetByAdmin).not.toHaveBeenCalled();
      // The caller holds the lock already; taking it again would wait for itself.
      expect(bruteForce.runAccountAttempt).not.toHaveBeenCalled();
    });

    it('applies the password policy when users change their own password', async () => {
      policy.validate.mockResolvedValue({ ok: false, errors: [] });

      await expect(service.changeOwnPassword(user as never, body.password, {})).rejects.toBeInstanceOf(
        PasswordPolicyViolationException,
      );
      expect(authService.changePassword).not.toHaveBeenCalled();
    });

    it('only logs when the notice about an own password change cannot be sent', async () => {
      const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      authService.notifyPasswordChanged.mockRejectedValue(new Error(`550 <${user.email}> rejected`));

      expect(service.notifyOwnPasswordChanged(user as never)).toBeUndefined();
      await new Promise(setImmediate);

      expect(authService.notifyPasswordChanged).toHaveBeenCalledWith(user);
      expect(logged).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('550 <[address]>'));
      logged.mockRestore();
    });

    it.each([
      ['an administrator', () => service.setUserPassword(7, body as never)],
      [
        'a reset link',
        () => service.changePasswordViaResetToken(7, { token: 'raw-token', password: body.password } as never),
      ],
    ])(
      'lets %s replace the password only while no sign-in is checked, and sends the email after that',
      async (_by, run) => {
        const held: boolean[] = [];
        authService.changePassword.mockImplementation(async () => void held.push(lockHeld));
        authService.notifyPasswordChanged.mockImplementation(async () => void held.push(lockHeld));

        await run();

        expect(bruteForce.runAccountAttempt).toHaveBeenCalledWith(7, expect.any(Function));
        expect(held).toEqual([true, false]);
      },
    );

    it('does not record a password that was not set', async () => {
      policy.validate.mockResolvedValue({ ok: false, errors: [] });

      await expect(service.setUserPassword(7, body as never)).rejects.toThrow();

      expect(recoveryStore.markPasswordSetByAdmin).not.toHaveBeenCalled();
    });
  });
});
