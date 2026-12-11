import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { UserAccount } from '@attraccess/application-models';
import { formatUserDisplayName } from '@attraccess/shared';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { identityAuditEvent } from '../../../audit/policies/identity';
import { fitAuditText } from '../../../audit/policies/projection';
import { AUDIT_RECORDER, type AuditOrigin, type AuditRecorder } from '../../../audit/recorder/audit-event';
import { RbacService } from '../../rbac/rbac.service';
import { UsersService } from '../../users/users.service';
import { SessionService } from '../session.service';
import { TOTP_STORE, type TotpStore } from '../credentials/credential-store.port';
import { isPrivilegedPermissionSet } from '../privileged-permissions';
import {
  ADMIN_CODE_TTL_MS,
  IDENTITY_CHECK_VALIDITY_MS,
  RECOVERY_APPROVAL_TTL_MS,
  RECOVERY_CHAIN_BLOCK_MS,
  RECOVERY_REQUEST_TTL_MS,
} from './recovery-constants';
import { generateRecoveryCode } from './recovery-code';
import { RecoveryCodesService } from './recovery-codes.service';
import { RecoveryNoticesService } from './recovery-notices.service';
import type {
  IssueRecoveryDto,
  IssueRecoveryResultDto,
  RecoveryOverviewDto,
  RecoveryRequestDto,
} from './two-factor-recovery.dto';
import {
  TWO_FACTOR_RECOVERY_STORE,
  type RecoveryMethod,
  type RecoveryRequestRecord,
  type TwoFactorRecoveryStore,
} from './two-factor-recovery-store.port';

export const RECOVERY_PERMISSION = 'users.two-factor.reset';

type Refusal =
  | 'self'
  | 'sso_user'
  | 'two_factor_not_enabled'
  | 'user_disabled'
  | 'after_password_reset'
  | 'in_person_only'
  | 'user_not_found'
  | 'approval_missing'
  | 'identity_check_missing'
  | 'approver_not_eligible'
  | 'request_not_open'
  | 'no_approver';

/** What a recovery is about, once the checks passed. */
interface RecoveryCase {
  method: Extract<RecoveryMethod, 'in_person' | 'card_tap'>;
  reason: string;
  readerId: number | null;
  cardId: number | null;
  approverId?: number;
}

type Actor = Pick<AuthenticatedUser, 'id' | 'username'> & { firstName?: string | null; lastName?: string | null };

/**
 * An administrator recovers the two-factor sign-in of a user who lost their authenticator app (ATT-1471). Nothing
 * here proves identity by email: the administrator checks the person in the room or with a card tap, then hands the
 * single-use code over in person. The code is never sent, never logged and never returned twice.
 */
@Injectable()
export class AdminRecoveryService {
  private readonly logger = new Logger(AdminRecoveryService.name);

  constructor(
    @Inject(TWO_FACTOR_RECOVERY_STORE) private readonly store: TwoFactorRecoveryStore,
    @Inject(TOTP_STORE) private readonly totp: TotpStore,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly usersService: UsersService,
    private readonly rbac: RbacService,
    private readonly sessions: SessionService,
    private readonly codes: RecoveryCodesService,
    private readonly notices: RecoveryNoticesService,
  ) {}

  // ---------------------------------------------------------------------------------------------------- overview

  async getOverview(viewer: Actor, targetId: number): Promise<RecoveryOverviewDto> {
    const target = await this.requireUser(targetId);
    const now = new Date();
    const [totp, remaining, sso, privileged, state, activeCode, request, approvers] = await Promise.all([
      this.totp.find(target.id),
      this.codes.count(target.id),
      this.usersService.isSSOUser(target.id),
      this.isPrivileged(target.id),
      this.store.getUserState(target.id),
      this.store.findActiveAdminCode(target.id, now),
      this.openRequest(target.id, now),
      this.eligibleApprovers(viewer.id, target.id),
    ]);
    const blockedUntil = this.windowEnd(state.passwordResetByEmailAt, now);
    const inPersonOnlyUntil = this.windowEnd(state.passwordSetByAdminAt, now);
    return {
      totpEnabled: !!totp?.enabledAt,
      recoveryCodesRemaining: remaining,
      ssoUser: sso,
      privileged,
      recoveryPending: state.recoveryPending,
      activeCode: activeCode ? { issuedAt: activeCode.issuedAt, expiresAt: activeCode.expiresAt } : null,
      pendingRequest: request ? await this.toRequestDto(request) : null,
      blockedUntil,
      inPersonOnlyUntil,
      eligibleApproverCount: approvers.length,
      canDecide:
        !!request && request.status === 'pending' && request.requesterId !== viewer.id && viewer.id !== target.id,
      canIssueApproved: !!request && request.status === 'approved' && request.requesterId === viewer.id,
    };
  }

  // -------------------------------------------------------------------------------------------- issue or request

  /** Issues the code, or, for a privileged account, files a request a second administrator has to approve. */
  async startRecovery(
    actor: Actor,
    targetId: number,
    dto: IssueRecoveryDto,
    origin: AuditOrigin,
  ): Promise<IssueRecoveryResultDto> {
    const reason = this.cleanText(dto.reason, 10, 'TwoFactorRecoveryReasonRequired');
    const base = { method: dto.method, reason };
    const target = await this.findTargetOrRefuse(actor, targetId, base, origin);
    await this.assertRecoverable(actor, target, dto.method, base, origin);
    const privileged = await this.isPrivileged(target.id);

    if (dto.method === 'card_tap' && !dto.identityCheckId) {
      await this.refuse(origin, target.id, 'identity_check_missing', base);
      throw new BadRequestException('TwoFactorRecoveryIdentityCheckMissing');
    }
    // Before the card check is used up: a refused request must leave it for the next attempt.
    const approvers = privileged ? await this.eligibleApprovers(actor.id, target.id) : [];
    if (privileged && approvers.length === 0) {
      await this.refuse(origin, target.id, 'no_approver', base, 'two_factor_admin_reset_requested');
      throw new ConflictException('TwoFactorRecoveryNoApprover');
    }
    let readerId: number | null = null;
    let cardId: number | null = null;
    if (dto.method === 'card_tap') {
      const check = await this.store.consumeIdentityCheck(
        dto.identityCheckId as string,
        actor.id,
        target.id,
        new Date(Date.now() - IDENTITY_CHECK_VALIDITY_MS),
      );
      if (!check) {
        await this.refuse(origin, target.id, 'identity_check_missing', base);
        throw new BadRequestException('TwoFactorRecoveryIdentityCheckMissing');
      }
      readerId = check.readerId;
      cardId = check.cardId;
    }
    const recoveryCase: RecoveryCase = { method: dto.method, reason, readerId, cardId };

    if (!privileged) return this.issue(actor, target, recoveryCase, origin);

    await this.store.cancelOpenRequests(target.id);
    const request = await this.store.createRequest({
      userId: target.id,
      requesterId: actor.id,
      method: dto.method,
      reason,
      readerId,
      cardId,
      expiresAt: new Date(Date.now() + RECOVERY_REQUEST_TTL_MS),
    });
    await this.audit.record(
      identityAuditEvent(
        'two_factor_admin_reset_requested',
        origin,
        { id: target.id },
        this.requestDetails(recoveryCase),
      ),
    );
    this.inBackground(() =>
      this.notices.tellAdmins('approval-needed', approvers, this.actorOf(actor), target, dto.method),
    );
    return { outcome: 'approval_required', request: await this.toRequestDto(request) };
  }

  async decide(
    actor: Actor,
    targetId: number,
    requestId: number,
    decision: 'approved' | 'rejected',
    note: string,
    origin: AuditOrigin,
  ): Promise<RecoveryRequestDto | null> {
    const cleanNote = this.cleanText(note, 3, 'TwoFactorRecoveryNoteRequired');
    const action = decision === 'approved' ? 'two_factor_admin_reset_approved' : 'two_factor_admin_reset_rejected';
    const refuseDecision = async (refusal: Refusal, exception: Error): Promise<never> => {
      await this.audit.record(
        identityAuditEvent(action, origin, { id: targetId }, { refusal, note: fitAuditText(cleanNote, 600) }, 'failed'),
      );
      throw exception;
    };
    const request = await this.openRequest(targetId, new Date());
    if (!request || request.id !== requestId) {
      return refuseDecision('request_not_open', new NotFoundException('TwoFactorRecoveryRequestNotFound'));
    }
    if (request.status !== 'pending') {
      return refuseDecision('request_not_open', new ConflictException('TwoFactorRecoveryRequestNotOpen'));
    }
    if (actor.id === request.requesterId || actor.id === request.userId) {
      return refuseDecision('approver_not_eligible', new ForbiddenException('TwoFactorRecoveryApproverNotEligible'));
    }
    const now = new Date();
    const decided = await this.store.decideRequest(request.id, {
      status: decision,
      deciderId: actor.id,
      note: cleanNote,
      decidedAt: now,
      approvalExpiresAt: decision === 'approved' ? new Date(now.getTime() + RECOVERY_APPROVAL_TTL_MS) : null,
    });
    if (!decided) return refuseDecision('request_not_open', new ConflictException('TwoFactorRecoveryRequestNotOpen'));
    await this.audit.record(
      identityAuditEvent(action, origin, { id: request.userId }, { note: fitAuditText(cleanNote, 600) }),
    );
    const updated = await this.store.findRequest(request.id);
    return updated && decision === 'approved' ? this.toRequestDto(updated) : null;
  }

  /** After an approval, the requesting administrator issues the code. The checks of the first step run again. */
  async issueApproved(
    actor: Actor,
    targetId: number,
    requestId: number,
    origin: AuditOrigin,
  ): Promise<IssueRecoveryResultDto> {
    const request = await this.requireOpenRequest(targetId, requestId);
    const base = { method: request.method, reason: request.reason };
    if (request.status !== 'approved' || request.requesterId !== actor.id || !request.deciderId) {
      await this.refuse(origin, request.userId, 'approval_missing', base);
      throw new ForbiddenException('TwoFactorRecoveryApprovalMissing');
    }
    const target = await this.findTargetOrRefuse(actor, targetId, base, origin);
    await this.assertRecoverable(actor, target, request.method, base, origin);
    // The approver, too, has to still be an eligible administrator (enabled, holding the permission).
    if (!(await this.eligibleApprovers(actor.id, target.id)).includes(request.deciderId)) {
      await this.refuse(origin, target.id, 'approver_not_eligible', base);
      throw new ForbiddenException('TwoFactorRecoveryApproverNotEligible');
    }
    if (!(await this.store.markRequestIssued(request.id))) {
      await this.refuse(origin, target.id, 'request_not_open', base);
      throw new ConflictException('TwoFactorRecoveryRequestNotOpen');
    }
    return this.issue(
      actor,
      target,
      {
        method: request.method,
        reason: request.reason,
        readerId: request.readerId,
        cardId: request.cardId,
        approverId: request.deciderId,
      },
      origin,
    );
  }

  // ------------------------------------------------------------------------------------------------ the issuing

  private async issue(
    actor: Actor,
    target: UserAccount,
    recoveryCase: RecoveryCase,
    origin: AuditOrigin,
  ): Promise<IssueRecoveryResultDto> {
    const code = generateRecoveryCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ADMIN_CODE_TTL_MS);
    await this.store.issueAdminCode(target.id, this.codes.hash(code), actor.id, now, expiresAt);
    await this.store.markAdminCodeIssued(target.id, now);
    await this.store.cancelOpenRequests(target.id);
    // A reset link that is still out would let the mailbox owner sign in with the new password and our code.
    await this.usersService.updateOne(target.id, { passwordResetToken: null, passwordResetTokenExpiresAt: null });
    await this.sessions.revokeAllUserSessions(target.id);

    await this.audit.record(
      identityAuditEvent('two_factor_admin_reset', origin, { id: target.id }, this.issueDetails(recoveryCase)),
    );
    // Not awaited: a slow mail server must not hold back the only response that carries the code.
    this.inBackground(() => this.notices.userWasReset(target.id, this.actorOf(actor), now));
    this.inBackground(async () => {
      const adminIds = (await this.rbac.getUserIdsWithPermission(RECOVERY_PERMISSION)).filter((id) => id !== actor.id);
      await this.notices.tellAdmins(
        'reset',
        await this.enabledIds(adminIds),
        this.actorOf(actor),
        target,
        recoveryCase.method,
      );
    });
    return { outcome: 'issued', code, expiresAt };
  }

  // -------------------------------------------------------------------------------------------------- the checks

  private async findTargetOrRefuse(
    actor: Actor,
    targetId: number,
    base: { method: string; reason: string },
    origin: AuditOrigin,
  ): Promise<UserAccount> {
    const target = await this.usersService.findOne({ id: targetId });
    if (!target) {
      await this.refuse(origin, targetId, 'user_not_found', base);
      throw new NotFoundException('UserNotFoundException');
    }
    return target;
  }

  /** The rules both the request and the later issuing have to pass. Every refusal leaves the account unchanged. */
  private async assertRecoverable(
    actor: Actor,
    target: UserAccount,
    method: string,
    base: { method: string; reason: string },
    origin: AuditOrigin,
  ): Promise<void> {
    const fail = async (refusal: Refusal, exception: Error): Promise<never> => {
      await this.refuse(origin, target.id, refusal, base);
      throw exception;
    };
    if (actor.id === target.id) await fail('self', new ForbiddenException('TwoFactorRecoverySelfNotAllowed'));
    if (await this.usersService.isSSOUser(target.id)) {
      await fail('sso_user', new BadRequestException('TwoFactorRecoverySsoUser'));
    }
    const totp = await this.totp.find(target.id);
    if (!totp?.enabledAt) await fail('two_factor_not_enabled', new BadRequestException('TwoFactorNotEnabled'));
    if (target.isDisabled) await fail('user_disabled', new ConflictException('TwoFactorRecoveryUserDisabled'));

    const state = await this.store.getUserState(target.id);
    const now = new Date();
    const blockedUntil = this.windowEnd(state.passwordResetByEmailAt, now);
    if (blockedUntil) {
      await fail(
        'after_password_reset',
        new ConflictException({
          statusCode: 409,
          message: 'TwoFactorRecoveryAfterPasswordReset',
          blockedUntil: blockedUntil.toISOString(),
        }),
      );
    }
    if (this.windowEnd(state.passwordSetByAdminAt, now) && method !== 'in_person') {
      await fail('in_person_only', new ConflictException('TwoFactorRecoveryInPersonOnly'));
    }
  }

  private async refuse(
    origin: AuditOrigin,
    targetId: number,
    refusal: Refusal,
    base: { method: string; reason: string },
    action: 'two_factor_admin_reset' | 'two_factor_admin_reset_requested' = 'two_factor_admin_reset',
  ): Promise<void> {
    await this.audit.record(
      identityAuditEvent(
        action,
        origin,
        { id: targetId },
        {
          refusal,
          method: base.method,
          recoveryReason: fitAuditText(base.reason, 600),
        },
        'failed',
      ),
    );
  }

  // --------------------------------------------------------------------------------------------------- helpers

  private async requireUser(id: number): Promise<UserAccount> {
    const user = await this.usersService.findOne({ id });
    if (!user) throw new NotFoundException('UserNotFoundException');
    return user;
  }

  private async requireOpenRequest(targetId: number, requestId: number): Promise<RecoveryRequestRecord> {
    const request = await this.openRequest(targetId, new Date());
    if (!request || request.id !== requestId) throw new NotFoundException('TwoFactorRecoveryRequestNotFound');
    return request;
  }

  /** The newest request that is still pending or approved and has not run out. */
  private async openRequest(userId: number, now: Date): Promise<RecoveryRequestRecord | null> {
    const request = await this.store.findOpenRequest(userId);
    if (!request) return null;
    if (request.status === 'pending' && request.expiresAt <= now) return null;
    if (request.status === 'approved' && (!request.approvalExpiresAt || request.approvalExpiresAt <= now)) return null;
    return request;
  }

  private async isPrivileged(userId: number): Promise<boolean> {
    return isPrivilegedPermissionSet(await this.rbac.getEffectivePermissions(userId, true));
  }

  /** Other administrators who may approve: they hold the permission, are enabled and are neither requester nor target. */
  private async eligibleApprovers(requesterId: number, targetId: number): Promise<number[]> {
    const holders = (await this.rbac.getUserIdsWithPermission(RECOVERY_PERMISSION)).filter(
      (id) => id !== requesterId && id !== targetId,
    );
    return this.enabledIds(holders);
  }

  private async enabledIds(ids: number[]): Promise<number[]> {
    const users = await Promise.all(ids.map((id) => this.usersService.findOne({ id })));
    return users.filter((user): user is UserAccount => !!user && !user.isDisabled).map((user) => user.id);
  }

  /**
   * Free text of an administrator as it is stored and audited: control characters (a line break from a text area)
   * and runs of whitespace become one space. The audit projection refuses text with control characters, which
   * would drop the event of the very reset it describes.
   */
  private cleanText(text: string, minLength: number, errorKey: string): string {
    // eslint-disable-next-line no-control-regex
    const cleaned = text.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
    if ([...cleaned].length < minLength) throw new BadRequestException(errorKey);
    return cleaned;
  }

  /** The end of a 7-day window that started at `start`, or null when it is over. */
  private windowEnd(start: Date | null, now: Date): Date | null {
    if (!start) return null;
    const end = new Date(start.getTime() + RECOVERY_CHAIN_BLOCK_MS);
    return end > now ? end : null;
  }

  private actorOf(actor: Actor) {
    return { id: actor.id, displayName: formatUserDisplayName(actor) };
  }

  private issueDetails(recoveryCase: RecoveryCase): Record<string, string | number> {
    return {
      ...this.requestDetails(recoveryCase),
      ...(recoveryCase.approverId ? { approverId: recoveryCase.approverId } : {}),
    };
  }

  private requestDetails(recoveryCase: RecoveryCase): Record<string, string | number> {
    return {
      method: recoveryCase.method,
      recoveryReason: fitAuditText(recoveryCase.reason, 600),
      ...(recoveryCase.readerId ? { readerId: recoveryCase.readerId } : {}),
      ...(recoveryCase.cardId ? { cardId: recoveryCase.cardId } : {}),
    };
  }

  private async toRequestDto(request: RecoveryRequestRecord): Promise<RecoveryRequestDto> {
    const requester = await this.usersService.findOne({ id: request.requesterId });
    return {
      id: request.id,
      userId: request.userId,
      requesterId: request.requesterId,
      requesterName: requester ? formatUserDisplayName(requester) : String(request.requesterId),
      method: request.method,
      reason: request.reason,
      status: request.status as 'pending' | 'approved',
      createdAt: request.createdAt,
      expiresAt: request.expiresAt,
      deciderId: request.deciderId,
      decisionNote: request.decisionNote,
      approvalExpiresAt: request.approvalExpiresAt,
    };
  }

  /** Notices never undo, fail or hold back a recovery that already happened: they run after the response. */
  private inBackground(action: () => Promise<void>): void {
    void action().catch((error: Error) => this.logger.error(`A recovery notice failed: ${error.message}`));
  }
}
