import { AuthenticationType, type UserAccount } from '@attraccess/application-models';
import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../../audit/recorder/audit-event';
import { UserNotFoundException } from '../../../exceptions/user.notFound.exception';
import { BruteForceProtectionService } from '../../rate-limiting/brute-force.service';
import { AccountLockedException } from '../../rate-limiting/exceptions';
import { UsersService } from '../../users/users.service';
import { AuthService } from '../auth.service';
import { TwoFactorService } from '../two-factor.service';
import { failedIdentityCheckEvent } from './identity-check-audit';

/** What the user typed to prove themselves. */
export interface CurrentPasswordProof {
  currentPassword?: string;
  twoFactorCode?: string;
}

/**
 * Asks someone who is signed in for their current password, and their authenticator code when they use one. This is a
 * second credential check, so failures count toward the account lockout like sign-in. Refusals are 403, never 401:
 * clients read a 401 as signed out.
 */
@Injectable()
export class CurrentPasswordCheckService {
  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly twoFactorService: TwoFactorService,
    private readonly bruteForce: BruteForceProtectionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** Runs `change` only when the proof holds, one attempt at a time per account. */
  async run<T>(
    userId: number,
    proof: CurrentPasswordProof,
    origin: AuditOrigin,
    change: (user: UserAccount) => Promise<T>,
  ): Promise<T> {
    return this.bruteForce.runAccountAttempt(userId, async () => {
      // Read inside the per-account lock: an earlier attempt may have locked or changed the account.
      const user = await this.usersService.findOne({ id: userId });
      if (!user) throw new UserNotFoundException(userId);
      await this.assertProof(user, proof, origin);
      return change(user);
    });
  }

  private async assertProof(user: UserAccount, proof: CurrentPasswordProof, origin: AuditOrigin): Promise<void> {
    const refused = (reason: Parameters<typeof failedIdentityCheckEvent>[3]) =>
      this.audit.record(failedIdentityCheckEvent(user.id, origin, 'password', reason));

    try {
      await this.bruteForce.assertAccountAllowed(user);
    } catch (error) {
      if (error instanceof AccountLockedException) await refused('account_locked');
      throw error;
    }
    if (await this.usersService.isSSOUser(user.id)) {
      throw new ForbiddenException('You cannot change the password of an SSO user');
    }
    if (!(await this.authService.hasLocalPassword(user.id))) {
      throw new ConflictException('NoLocalPassword');
    }
    if (!proof.currentPassword) {
      await refused('invalid_input');
      throw new ForbiddenException('CurrentPasswordInvalid');
    }

    const passwordMatches = await this.authService.validateAuthenticationDetails(user.id, {
      type: AuthenticationType.LOCAL_PASSWORD,
      details: { password: proof.currentPassword },
    });
    if (!passwordMatches) {
      await this.bruteForce.recordAccountFailure(user.id);
      await refused('invalid_credentials');
      throw new ForbiddenException('CurrentPasswordInvalid');
    }

    const code = await this.twoFactorService.checkCode(user.id, proof.twoFactorCode);
    if (code === 'missing') {
      await refused('two_factor_required');
      throw new ForbiddenException('TwoFactorRequired');
    }
    if (code === 'invalid') {
      await this.bruteForce.recordAccountFailure(user.id);
      await refused('two_factor_invalid');
      throw new ForbiddenException('TwoFactorInvalidCode');
    }
  }
}
