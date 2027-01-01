import type { UserAccount } from '@attraccess/application-models';
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { identityAuditEvent } from '../../audit/policies/identity';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../audit/recorder/audit-event';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { SessionService } from '../auth/session.service';
import { BruteForceProtectionService } from '../rate-limiting/brute-force.service';
import { RbacService } from '../rbac/rbac.service';
import { SetUserPasswordDto } from './dtos/setUserPassword.dto';
import { UserPasswordService } from './user-password.service';
import { UsersService } from './users.service';

/** Changes an administrator makes to another user's account, and their identity audit. */
@Injectable()
export class UserAdministrationService {
  constructor(
    private readonly usersService: UsersService,
    private readonly passwordService: UserPasswordService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly sessionService: SessionService,
    private readonly rbacService: RbacService,
    private readonly bruteForce: BruteForceProtectionService,
  ) {}

  async deleteUser(id: number, actor: AuthenticatedUser, origin: AuditOrigin): Promise<void> {
    await this.rbacService.assertMayControlAccount(actor, id);
    await this.usersService.deleteOne(id);
    await this.record('user_deleted', id, origin);
    await this.sessionService.removeSessionsOfDeletedUser(id);
  }

  /** The user's own deletion, confirmed with the token from the email. */
  async confirmSelfDeletion(email: string, token: string): Promise<{ alreadyDeleted: boolean }> {
    const deletedId = await this.usersService.confirmSelfDeletion(email, token);
    if (deletedId !== null) await this.sessionService.removeSessionsOfDeletedUser(deletedId);
    return { alreadyDeleted: deletedId === null };
  }

  async setPassword(id: number, body: SetUserPasswordDto, actor: AuthenticatedUser, origin: AuditOrigin) {
    await this.rbacService.assertMayControlAccount(actor, id);
    await this.passwordService.setUserPassword(id, body, () => this.record('user_updated', id, origin, 'password'));
  }

  async changeUsername(
    id: number,
    username: string,
    actor: AuthenticatedUser,
    origin: AuditOrigin,
  ): Promise<UserAccount> {
    const user = await this.usersService.changeUsername(id, username, actor);
    await this.record('user_updated', id, origin, 'username');
    return user;
  }

  async changeName(
    id: number,
    name: { firstName?: string | null; lastName?: string | null },
    origin: AuditOrigin,
  ): Promise<UserAccount> {
    const user = await this.usersService.changeName(id, name);
    await this.record('user_updated', id, origin, 'name');
    return user;
  }

  async changeEmail(id: number, email: string, actor: AuthenticatedUser, origin: AuditOrigin): Promise<UserAccount> {
    await this.rbacService.assertMayControlAccount(actor, id);
    const user = await this.usersService.changeEmail(id, email, actor);
    await this.record('user_updated', id, origin, 'email');
    return user;
  }

  async changeBillingFactor(id: number, billingFactor: number, origin: AuditOrigin): Promise<UserAccount> {
    const user = await this.usersService.changeBillingFactor(id, billingFactor);
    await this.record('user_updated', id, origin, 'billingFactor');
    return user;
  }

  /**
   * Disables or enables another user's account. Disabling ends all of the user's sessions; their API tokens and MCP
   * grants stay but are refused while the account is disabled. Enabling restores nothing: the user signs in again.
   * Setting the current state again changes and audits nothing.
   */
  async setDisabled(
    id: number,
    isDisabled: boolean,
    actor: Pick<AuthenticatedUser, 'id'>,
    origin: AuditOrigin,
  ): Promise<UserAccount> {
    if (isDisabled && actor.id === id) {
      throw new BadRequestException('CannotDisableOwnAccount');
    }
    const { user, changed } = await this.usersService.setDisabled(id, isDisabled);
    // Audited before the sessions are revoked, so a failing session store cannot drop the record of a committed change.
    if (changed) await this.record(isDisabled ? 'user_disabled' : 'user_enabled', id, origin);
    // Revoked on every disable request, also when the account already was disabled: a retry after a failed
    // revocation (session store down) still ends the sessions. Revoking is idempotent.
    if (isDisabled) await this.sessionService.revokeAllUserSessions(id);
    return user;
  }

  /** When the lock after too many wrong passwords ends, or null when the account is not locked. */
  async getLockedUntil(id: number): Promise<Date | null> {
    return this.bruteForce.lockedUntil(await this.getUser(id));
  }

  /**
   * Lets a user who was locked out by wrong passwords try again at once. Never your own account: the lock is what stops
   * somebody at an open session from guessing its password.
   */
  async unlock(id: number, actor: AuthenticatedUser, origin: AuditOrigin): Promise<void> {
    if (actor.id === id) throw new BadRequestException('CannotUnlockOwnAccount');
    await this.rbacService.assertMayControlAccount(actor, id);
    await this.bruteForce.unlockAccount(await this.getUser(id));
    await this.record('user_unlocked', id, origin);
  }

  private async getUser(id: number): Promise<UserAccount> {
    const user = await this.usersService.findOne({ id });
    if (!user) throw new UserNotFoundException(id);
    return user;
  }

  private async record(
    action: 'user_deleted' | 'user_updated' | 'user_disabled' | 'user_enabled' | 'user_unlocked',
    userId: number,
    origin: AuditOrigin,
    field?: 'username' | 'name' | 'email' | 'password' | 'billingFactor',
  ): Promise<void> {
    await this.audit.record(identityAuditEvent(action, origin, { id: userId }, field ? { field } : {}));
  }
}
