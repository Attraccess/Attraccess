import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { RECOVERY_APPROVAL_TTL_MS, RECOVERY_CHAIN_BLOCK_MS } from './recovery-constants';
import { RECOVERY_PERMISSION } from './admin-recovery.service';
import type { RecoveryRequestRecord } from './two-factor-recovery-store.port';
import { ADMIN, DAY, REASON, account, adminRecoveryFixture, openRequest, origin } from './admin-recovery.test-fixture';

describe('AdminRecoveryService approval of a privileged recovery', () => {
  const fx = adminRecoveryFixture();
  const { store, accounts, permissions, rbac, sessions, audit, noState } = fx;
  const refusalsAudited = fx.refusalsAudited;
  const service = new Proxy({} as typeof fx.service, {
    get: (_target, property) => Reflect.get(fx.service, property),
  });

  describe('deciding on a request', () => {
    const approver = { id: 3, username: 'second' };
    beforeEach(() => {
      permissions.set(2, new Set(['users.manage']));
      store.findOpenRequest.mockResolvedValue(openRequest());
      store.decideRequest.mockResolvedValue(true);
      store.findRequest.mockResolvedValue(openRequest({ status: 'approved', deciderId: 3 }));
    });

    it('lets a second administrator approve, for 24 hours, and audits the note', async () => {
      const result = await service.decide(approver, 2, 50, 'approved', ' Checked in the lab ', origin);

      expect(result).toMatchObject({ id: 50, status: 'approved' });
      const decision = store.decideRequest.mock.calls[0][1];
      expect(decision).toMatchObject({ status: 'approved', deciderId: 3, note: 'Checked in the lab' });
      expect(decision.approvalExpiresAt.getTime() - decision.decidedAt.getTime()).toBe(RECOVERY_APPROVAL_TTL_MS);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.two_factor_admin_reset_approved',
          subject: { type: 'identity.user', id: 2 },
          details: { note: 'Checked in the lab' },
        }),
      );
    });

    it('records a rejection without an approval window', async () => {
      const result = await service.decide(approver, 2, 50, 'rejected', 'Not convinced', origin);

      expect(result).toBeNull();
      expect(store.decideRequest.mock.calls[0][1]).toMatchObject({ status: 'rejected', approvalExpiresAt: null });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.two_factor_admin_reset_rejected' }),
      );
    });

    it('refuses the requester and the target as approver', async () => {
      await expect(service.decide(ADMIN, 2, 50, 'approved', 'I approve myself', origin)).rejects.toThrow(
        new ForbiddenException('TwoFactorRecoveryApproverNotEligible'),
      );
      await expect(
        service.decide({ id: 2, username: 'user2' }, 2, 50, 'approved', 'Let me in', origin),
      ).rejects.toThrow(ForbiddenException);
      expect(store.decideRequest).not.toHaveBeenCalled();
      expect(refusalsAudited()).toEqual(['approver_not_eligible', 'approver_not_eligible']);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.two_factor_admin_reset_approved', outcome: 'failed' }),
      );
    });

    it('refuses a request that is decided, expired, or another one', async () => {
      store.findOpenRequest.mockResolvedValue(
        openRequest({ status: 'approved', approvalExpiresAt: new Date(Date.now() + DAY) }),
      );
      await expect(service.decide(approver, 2, 50, 'approved', 'Twice', origin)).rejects.toThrow(
        new ConflictException('TwoFactorRecoveryRequestNotOpen'),
      );

      store.findOpenRequest.mockResolvedValue(openRequest({ expiresAt: new Date(Date.now() - 1000) }));
      await expect(service.decide(approver, 2, 50, 'approved', 'Too late', origin)).rejects.toThrow(NotFoundException);

      store.findOpenRequest.mockResolvedValue(openRequest());
      await expect(service.decide(approver, 2, 51, 'approved', 'Wrong id', origin)).rejects.toThrow(NotFoundException);
      expect(store.decideRequest).not.toHaveBeenCalled();
      expect(refusalsAudited()).toEqual(['request_not_open', 'request_not_open', 'request_not_open']);
    });

    it('loses a race against another decision', async () => {
      store.decideRequest.mockResolvedValue(false);

      await expect(service.decide(approver, 2, 50, 'approved', 'Second to click', origin)).rejects.toThrow(
        new ConflictException('TwoFactorRecoveryRequestNotOpen'),
      );
      expect(refusalsAudited()).toEqual(['request_not_open']);
    });

    it('needs a note that is not only whitespace', async () => {
      await expect(service.decide(approver, 2, 50, 'approved', '  \n  ', origin)).rejects.toThrow(
        new BadRequestException('TwoFactorRecoveryNoteRequired'),
      );
    });

    it('flattens line breaks in the note so the audit event is not dropped', async () => {
      await service.decide(approver, 2, 50, 'approved', 'Checked\nin the lab', origin);

      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ details: { note: 'Checked in the lab' } }));
    });
  });

  describe('issuing after the approval', () => {
    const approved = (extra: Partial<RecoveryRequestRecord> = {}) =>
      openRequest({
        status: 'approved',
        deciderId: 3,
        approvalExpiresAt: new Date(Date.now() + DAY),
        readerId: 12,
        cardId: 34,
        method: 'card_tap',
        ...extra,
      });
    beforeEach(() => {
      permissions.set(2, new Set(['users.manage']));
      store.findOpenRequest.mockResolvedValue(approved());
      store.markRequestIssued.mockResolvedValue(true);
    });

    it('lets the requester issue the code and audits the approver, reader and card', async () => {
      const result = await service.issueApproved(ADMIN, 2, 50, origin);

      expect(result).toMatchObject({ outcome: 'issued' });
      expect(store.markRequestIssued).toHaveBeenCalledWith(50);
      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(2);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.two_factor_admin_reset',
          outcome: 'succeeded',
          details: { method: 'card_tap', recoveryReason: REASON, readerId: 12, cardId: 34, approverId: 3 },
        }),
      );
    });

    it.each([
      ['another administrator', { id: 4, username: 'other' }],
      ['the approver', { id: 3, username: 'second' }],
    ])('refuses %s', async (_name, actor) => {
      await expect(service.issueApproved(actor, 2, 50, origin)).rejects.toThrow(
        new ForbiddenException('TwoFactorRecoveryApprovalMissing'),
      );
      expect(refusalsAudited()).toEqual(['approval_missing']);
      expect(store.issueAdminCode).not.toHaveBeenCalled();
    });

    it.each([
      ['was disabled', () => accounts.set(3, account(3, { isDisabled: true }))],
      ['lost the permission', () => rbac.getUserIdsWithPermission.mockResolvedValue([1, 4])],
    ])('refuses when the approver %s meanwhile', async (_name, change) => {
      change();

      await expect(service.issueApproved(ADMIN, 2, 50, origin)).rejects.toThrow(
        new ForbiddenException('TwoFactorRecoveryApproverNotEligible'),
      );
      expect(refusalsAudited()).toEqual(['approver_not_eligible']);
      expect(store.markRequestIssued).not.toHaveBeenCalled();
      expect(store.issueAdminCode).not.toHaveBeenCalled();
    });

    it('refuses a request that is still pending', async () => {
      store.findOpenRequest.mockResolvedValue(openRequest());

      await expect(service.issueApproved(ADMIN, 2, 50, origin)).rejects.toThrow(ForbiddenException);
      expect(store.issueAdminCode).not.toHaveBeenCalled();
    });

    it('refuses an approval that ran out', async () => {
      store.findOpenRequest.mockResolvedValue(approved({ approvalExpiresAt: new Date(Date.now() - 1000) }));

      await expect(service.issueApproved(ADMIN, 2, 50, origin)).rejects.toThrow(NotFoundException);
      expect(store.issueAdminCode).not.toHaveBeenCalled();
    });

    it('checks the rules again: the user was disabled meanwhile', async () => {
      accounts.set(2, account(2, { isDisabled: true }));

      await expect(service.issueApproved(ADMIN, 2, 50, origin)).rejects.toThrow(ConflictException);
      expect(refusalsAudited()).toEqual(['user_disabled']);
      expect(store.markRequestIssued).not.toHaveBeenCalled();
      expect(store.issueAdminCode).not.toHaveBeenCalled();
    });

    it('checks the rules again: an email password reset happened meanwhile', async () => {
      store.getUserState.mockResolvedValue({ ...noState, passwordResetByEmailAt: new Date(), recoveryPending: false });

      await expect(service.issueApproved(ADMIN, 2, 50, origin)).rejects.toThrow(ConflictException);
      expect(refusalsAudited()).toEqual(['after_password_reset']);
      expect(store.issueAdminCode).not.toHaveBeenCalled();
    });

    it('checks the rules again: an administrator set a password, so only in person is left', async () => {
      store.getUserState.mockResolvedValue({ ...noState, passwordSetByAdminAt: new Date(), recoveryPending: false });

      await expect(service.issueApproved(ADMIN, 2, 50, origin)).rejects.toThrow(
        new ConflictException('TwoFactorRecoveryInPersonOnly'),
      );
      expect(store.issueAdminCode).not.toHaveBeenCalled();
    });

    it('issues once: a second click finds the request spent', async () => {
      store.markRequestIssued.mockResolvedValue(false);

      await expect(service.issueApproved(ADMIN, 2, 50, origin)).rejects.toThrow(
        new ConflictException('TwoFactorRecoveryRequestNotOpen'),
      );
      expect(store.issueAdminCode).not.toHaveBeenCalled();
      expect(refusalsAudited()).toEqual(['request_not_open']);
    });
  });

  describe('overview', () => {
    it('shows the viewer what they may do with the open request', async () => {
      permissions.set(2, new Set(['users.manage']));
      store.findOpenRequest.mockResolvedValue(openRequest());

      const asApprover = await service.getOverview({ id: 3, username: 'second' }, 2);
      const asRequester = await service.getOverview(ADMIN, 2);

      expect(asApprover).toMatchObject({
        canDecide: true,
        canIssueApproved: false,
        privileged: true,
        totpEnabled: true,
      });
      expect(asRequester).toMatchObject({ canDecide: false, canIssueApproved: false });
      expect(asRequester.pendingRequest).toMatchObject({ id: 50, requesterName: 'user1' });
    });

    it('reports the 7-day windows and the active code without its hash', async () => {
      const resetAt = new Date(Date.now() - DAY);
      store.getUserState.mockResolvedValue({ ...noState, passwordResetByEmailAt: resetAt, recoveryPending: true });
      store.findActiveAdminCode.mockResolvedValue({
        userId: 2,
        issuerId: 1,
        issuedAt: new Date(),
        expiresAt: new Date(Date.now() + 1000),
      });

      const overview = await service.getOverview(ADMIN, 2);

      expect(overview.blockedUntil).toEqual(new Date(resetAt.getTime() + RECOVERY_CHAIN_BLOCK_MS));
      expect(overview.inPersonOnlyUntil).toBeNull();
      expect(overview.recoveryPending).toBe(true);
      expect(Object.keys(overview.activeCode as object).sort()).toEqual(['expiresAt', 'issuedAt']);
      expect(overview.eligibleApproverCount).toBe(2);
      expect(rbac.getUserIdsWithPermission).toHaveBeenCalledWith(RECOVERY_PERMISSION);
    });
  });
});
