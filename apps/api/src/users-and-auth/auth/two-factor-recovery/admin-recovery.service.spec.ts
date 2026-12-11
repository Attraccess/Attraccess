import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ADMIN_CODE_TTL_MS, RECOVERY_CHAIN_BLOCK_MS, RECOVERY_REQUEST_TTL_MS } from './recovery-constants';
import { ADMIN, DAY, REASON, account, adminRecoveryFixture, origin } from './admin-recovery.test-fixture';

describe('AdminRecoveryService', () => {
  const fx = adminRecoveryFixture();
  const { store, totp, audit, accounts, usersService, permissions, rbac, sessions, notices, tokenHash, noState } = fx;
  const refusalsAudited = fx.refusalsAudited;
  const service = new Proxy({} as typeof fx.service, {
    get: (_target, property) => Reflect.get(fx.service, property),
  });

  describe('refusals', () => {
    const start = (targetId = 2, method: 'in_person' | 'card_tap' = 'in_person') =>
      service.startRecovery(ADMIN, targetId, { method, reason: REASON }, origin);
    const expectUnchanged = () => {
      expect(store.issueAdminCode).not.toHaveBeenCalled();
      expect(store.createRequest).not.toHaveBeenCalled();
      expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
      expect(usersService.updateOne).not.toHaveBeenCalled();
      expect(notices.userWasReset).not.toHaveBeenCalled();
    };

    it('refuses to recover the own sign-in', async () => {
      await expect(start(1)).rejects.toThrow(new ForbiddenException('TwoFactorRecoverySelfNotAllowed'));
      expect(refusalsAudited()).toEqual(['self']);
      expectUnchanged();
    });

    it('refuses an SSO user, whose provider owns the second factor', async () => {
      usersService.isSSOUser.mockResolvedValue(true);

      await expect(start()).rejects.toThrow(new BadRequestException('TwoFactorRecoverySsoUser'));
      expect(refusalsAudited()).toEqual(['sso_user']);
      expectUnchanged();
    });

    it.each([
      ['no authenticator at all', null],
      ['an authenticator that was never confirmed', { id: 9, userId: 2, enabledAt: null }],
    ])('refuses a user with %s', async (_name, credential) => {
      totp.find.mockResolvedValue(credential);

      await expect(start()).rejects.toThrow(new BadRequestException('TwoFactorNotEnabled'));
      expect(refusalsAudited()).toEqual(['two_factor_not_enabled']);
      expectUnchanged();
    });

    it('refuses a disabled account', async () => {
      accounts.set(2, account(2, { isDisabled: true }));

      await expect(start()).rejects.toThrow(new ConflictException('TwoFactorRecoveryUserDisabled'));
      expect(refusalsAudited()).toEqual(['user_disabled']);
      expectUnchanged();
    });

    it('refuses an unknown user and audits it', async () => {
      await expect(start(99)).rejects.toThrow(NotFoundException);
      expect(refusalsAudited()).toEqual(['user_not_found']);
      expectUnchanged();
    });

    it('refuses for 7 days after a password reset by email and names when it ends', async () => {
      const resetAt = new Date(Date.now() - 2 * DAY);
      store.getUserState.mockResolvedValue({ ...noState, passwordResetByEmailAt: resetAt, recoveryPending: false });

      const failure = await start().catch((error) => error);

      expect(failure).toBeInstanceOf(ConflictException);
      expect(failure.getResponse()).toEqual({
        statusCode: 409,
        message: 'TwoFactorRecoveryAfterPasswordReset',
        blockedUntil: new Date(resetAt.getTime() + RECOVERY_CHAIN_BLOCK_MS).toISOString(),
      });
      expect(refusalsAudited()).toEqual(['after_password_reset']);
      expectUnchanged();
    });

    it('allows a recovery once the 7 days after the password reset are over', async () => {
      store.getUserState.mockResolvedValue({
        ...noState,
        passwordResetByEmailAt: new Date(Date.now() - RECOVERY_CHAIN_BLOCK_MS - 1000),
        recoveryPending: false,
      });

      await expect(start()).resolves.toMatchObject({ outcome: 'issued' });
    });

    it('accepts only the method in person for 7 days after an administrator set the password', async () => {
      store.getUserState.mockResolvedValue({ ...noState, passwordSetByAdminAt: new Date(), recoveryPending: false });

      await expect(start(2, 'card_tap')).rejects.toThrow(new ConflictException('TwoFactorRecoveryInPersonOnly'));
      expect(refusalsAudited()).toEqual(['in_person_only']);
      expectUnchanged();
      await expect(start(2, 'in_person')).resolves.toMatchObject({ outcome: 'issued' });
    });

    it('audits a refusal with method, refusal and reason, and never with a code', async () => {
      await start(1).catch(() => undefined);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.two_factor_admin_reset',
          outcome: 'failed',
          subject: { type: 'identity.user', id: 1 },
          details: { refusal: 'self', method: 'in_person', recoveryReason: REASON },
        }),
      );
    });

    it('needs a passed identity check for the card tap method, and spends it once for this administrator and user', async () => {
      await expect(service.startRecovery(ADMIN, 2, { method: 'card_tap', reason: REASON }, origin)).rejects.toThrow(
        new BadRequestException('TwoFactorRecoveryIdentityCheckMissing'),
      );
      store.consumeIdentityCheck.mockResolvedValue(null);
      await expect(
        service.startRecovery(ADMIN, 2, { method: 'card_tap', reason: REASON, identityCheckId: 'check-1' }, origin),
      ).rejects.toThrow(new BadRequestException('TwoFactorRecoveryIdentityCheckMissing'));

      expect(store.consumeIdentityCheck).toHaveBeenCalledWith('check-1', 1, 2, expect.any(Date));
      expect(refusalsAudited()).toEqual(['identity_check_missing', 'identity_check_missing']);
      expectUnchanged();
    });

    it('does not spend an identity check when another rule already refuses', async () => {
      usersService.isSSOUser.mockResolvedValue(true);

      await expect(
        service.startRecovery(ADMIN, 2, { method: 'card_tap', reason: REASON, identityCheckId: 'check-1' }, origin),
      ).rejects.toThrow(BadRequestException);

      expect(store.consumeIdentityCheck).not.toHaveBeenCalled();
    });

    it('turns a reason that is only whitespace or control characters down before anything is checked', async () => {
      await expect(
        service.startRecovery(ADMIN, 2, { method: 'in_person', reason: ' \n\t   \n    ' }, origin),
      ).rejects.toThrow(new BadRequestException('TwoFactorRecoveryReasonRequired'));
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('an unprivileged target', () => {
    it('gets a code at once: stored as a hash, valid for 30 minutes, with the earlier code replaced', async () => {
      const before = Date.now();

      const result = await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: `  ${REASON}  ` }, origin);

      expect(result.outcome).toBe('issued');
      if (result.outcome !== 'issued') throw new Error('unreachable');
      expect(result.code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      const [userId, hash, issuerId, issuedAt, expiresAt] = store.issueAdminCode.mock.calls[0];
      expect([userId, issuerId]).toEqual([2, 1]);
      expect(hash).toBe(tokenHash.hashRecoveryCode(result.code.replace('-', '')));
      expect(hash).not.toContain(result.code.replace('-', ''));
      expect(expiresAt.getTime() - issuedAt.getTime()).toBe(ADMIN_CODE_TTL_MS);
      expect(result.expiresAt).toEqual(expiresAt);
      expect(issuedAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(store.markAdminCodeIssued).toHaveBeenCalledWith(2, issuedAt);
    });

    it('ends every session, voids a reset link that is out, cancels open requests and audits the reset', async () => {
      await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin);

      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(2);
      expect(usersService.updateOne).toHaveBeenCalledWith(2, {
        passwordResetToken: null,
        passwordResetTokenExpiresAt: null,
      });
      expect(store.cancelOpenRequests).toHaveBeenCalledWith(2);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.two_factor_admin_reset',
          outcome: 'succeeded',
          subject: { type: 'identity.user', id: 2 },
          details: { method: 'in_person', recoveryReason: REASON },
        }),
      );
      expect(notices.userWasReset).toHaveBeenCalledWith(2, { id: 1, displayName: 'Ada Admin' }, expect.any(Date));
    });

    it('tells the other administrators, never the one who did it, and only enabled ones', async () => {
      accounts.set(4, account(4, { isDisabled: true }));

      await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin);
      // The notices go out after the response.
      await new Promise((resolve) => setImmediate(resolve));

      expect(notices.tellAdmins).toHaveBeenCalledWith('reset', [3], expect.anything(), expect.anything(), 'in_person');
    });

    it('does not wait for a slow mail server before handing the code over', async () => {
      notices.userWasReset.mockReturnValueOnce(new Promise(() => undefined));
      notices.tellAdmins.mockReturnValueOnce(new Promise(() => undefined));

      await expect(
        service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin),
      ).resolves.toMatchObject({ outcome: 'issued' });
    });

    it('still hands the code over when a notice fails', async () => {
      notices.userWasReset.mockRejectedValueOnce(new Error('smtp down'));
      notices.tellAdmins.mockRejectedValueOnce(new Error('push down'));

      await expect(
        service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin),
      ).resolves.toMatchObject({ outcome: 'issued' });
    });

    it('records the reader and card of a passed card-tap check', async () => {
      store.consumeIdentityCheck.mockResolvedValue({ id: 'check-1', readerId: 12, cardId: 34 });

      await service.startRecovery(ADMIN, 2, { method: 'card_tap', reason: REASON, identityCheckId: 'check-1' }, origin);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.two_factor_admin_reset',
          details: { method: 'card_tap', recoveryReason: REASON, readerId: 12, cardId: 34 },
        }),
      );
    });

    it('never puts the issued code into an audit event, a notice or a stored hash', async () => {
      const result = await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin);
      if (result.outcome !== 'issued') throw new Error('unreachable');
      // The notices go out after the response.
      await new Promise((resolve) => setImmediate(resolve));
      expect(notices.tellAdmins).toHaveBeenCalled();

      const everythingElse = JSON.stringify([
        audit.record.mock.calls,
        notices.tellAdmins.mock.calls,
        notices.userWasReset.mock.calls,
        store.issueAdminCode.mock.calls,
        usersService.updateOne.mock.calls,
        sessions.revokeAllUserSessions.mock.calls,
      ]).toUpperCase();
      expect(everythingElse).not.toContain(result.code);
      expect(everythingElse).not.toContain(result.code.replace('-', ''));
    });

    it('gives every recovery a new code', async () => {
      const first = await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin);
      const second = await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin);

      expect(first).not.toEqual(second);
      expect(store.issueAdminCode).toHaveBeenCalledTimes(2);
    });
  });

  describe('a privileged target', () => {
    beforeEach(() => {
      permissions.set(2, new Set(['users.manage']));
      store.getUserState.mockResolvedValue({ ...noState, recoveryPending: false });
    });

    it('creates a request instead of a code, and tells the other administrators to approve', async () => {
      const result = await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin);

      expect(result).toMatchObject({ outcome: 'approval_required', request: { id: 51, userId: 2, requesterId: 1 } });
      expect(result).not.toHaveProperty('code');
      expect(store.issueAdminCode).not.toHaveBeenCalled();
      expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
      const created = store.createRequest.mock.calls[0][0];
      expect(created).toMatchObject({ userId: 2, requesterId: 1, method: 'in_person', reason: REASON });
      expect(created.expiresAt.getTime() - Date.now()).toBeGreaterThan(RECOVERY_REQUEST_TTL_MS - 5000);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.two_factor_admin_reset_requested', outcome: 'succeeded' }),
      );
      expect(notices.tellAdmins).toHaveBeenCalledWith(
        'approval-needed',
        [3, 4],
        { id: 1, displayName: 'Ada Admin' },
        expect.objectContaining({ id: 2 }),
        'in_person',
      );
    });

    it('replaces an earlier open request', async () => {
      await service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin);

      expect(store.cancelOpenRequests).toHaveBeenCalledWith(2);
      expect(store.cancelOpenRequests.mock.invocationCallOrder[0]).toBeLessThan(
        store.createRequest.mock.invocationCallOrder[0],
      );
    });

    it('has no one to approve when the requester and the target are the only holders of the permission', async () => {
      rbac.getUserIdsWithPermission.mockResolvedValue([1, 2]);

      await expect(service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin)).rejects.toThrow(
        new ConflictException('TwoFactorRecoveryNoApprover'),
      );
      expect(store.createRequest).not.toHaveBeenCalled();
      expect(refusalsAudited()).toEqual(['no_approver']);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.two_factor_admin_reset_requested', outcome: 'failed' }),
      );
    });

    it('keeps a passed card check when the request is refused for lack of an approver', async () => {
      rbac.getUserIdsWithPermission.mockResolvedValue([1, 2]);

      await expect(
        service.startRecovery(ADMIN, 2, { method: 'card_tap', reason: REASON, identityCheckId: 'check-1' }, origin),
      ).rejects.toThrow(new ConflictException('TwoFactorRecoveryNoApprover'));
      expect(store.consumeIdentityCheck).not.toHaveBeenCalled();
      expect(store.cancelOpenRequests).not.toHaveBeenCalled();
    });

    it('does not count disabled administrators as approvers', async () => {
      accounts.set(3, account(3, { isDisabled: true }));
      accounts.set(4, account(4, { isDisabled: true }));

      await expect(service.startRecovery(ADMIN, 2, { method: 'in_person', reason: REASON }, origin)).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
