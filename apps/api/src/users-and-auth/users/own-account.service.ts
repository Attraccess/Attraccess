import type { UserAccount } from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { identityAuditEvent } from '../../audit/policies/identity';
import { AUDIT_RECORDER, AuditRecorder } from '../../audit/recorder/audit-event';
import { CurrentPasswordCheckService } from '../auth/identity-check/current-password-check.service';
import { IdentityCheckCaller, SelfIdentityCheckService } from '../auth/identity-check/self-identity-check.service';
import { ChangeMyEmailDto } from './dtos/changeMyEmail.dto';
import { ChangeMyPasswordDto } from './dtos/changeMyPassword.dto';
import { UserPasswordService } from './user-password.service';
import { UsersService } from './users.service';

/** Changes of the own account that need the user to prove themselves first, and their identity audit. */
@Injectable()
export class OwnAccountService {
  constructor(
    private readonly usersService: UsersService,
    private readonly passwordService: UserPasswordService,
    private readonly passwordCheck: CurrentPasswordCheckService,
    private readonly identityCheck: SelfIdentityCheckService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** Always needs the old password. The session in use stays signed in, every other one ends. */
  async changePassword(caller: IdentityCheckCaller, body: ChangeMyPasswordDto): Promise<void> {
    const user = await this.passwordCheck.run(caller.userId, body, caller.origin, async (account) => {
      await this.passwordService.changeOwnPassword(account, body.password, {
        keepSessionId: caller.sessionId,
        onReplaced: () => this.recordUpdate(caller, 'password'),
      });
      return account;
    });
    this.passwordService.notifyOwnPasswordChanged(user);
  }

  /** `user` is the caller with their permissions: `users.update` lifts the limit of mails to one mailbox. */
  async changeEmail(
    caller: IdentityCheckCaller,
    body: ChangeMyEmailDto,
    user: Pick<AuthenticatedUser, 'id' | 'effectivePermissions'>,
  ): Promise<UserAccount> {
    await this.identityCheck.assertConfirmed(caller, body.identityCheck);
    const before = await this.usersService.findOne({ id: caller.userId });
    const changed = await this.usersService.changeEmail(caller.userId, body.email, user);
    // Saving the current address again changes nothing.
    if (changed.email !== before?.email) await this.recordUpdate(caller, 'email');
    return changed;
  }

  private async recordUpdate(caller: IdentityCheckCaller, field: 'email' | 'password'): Promise<void> {
    await this.audit.record(identityAuditEvent('user_updated', caller.origin, { id: caller.userId }, { field }));
  }
}
