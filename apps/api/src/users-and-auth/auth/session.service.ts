import { Injectable, Logger, Inject, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type {
  AuthenticatedSessionUser,
  SessionStats,
  SsoLogoutReceipt,
  SsoSessionContext,
  UserSessionSummary,
} from '@attraccess/application-models';
import { randomBytes } from 'crypto';
import { TokenHashService } from '../../encryption/token-hash.service';
import { MetricsService } from '../../metrics/metrics.service';
import { CronTimer } from '../../metrics/instrumentation/cron/cron.helper';
import { SESSION_STORE, SessionStore, SessionMetadata } from './session-store/session-store';
import { identityAuditEvent } from '../../audit/policies/identity';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../audit/recorder/audit-event';
import { isValkeyUnavailableError } from '../../valkey/valkey-unavailable';

import { SsoSessionSelector } from './session-store/sso-session-selector';

export type { SessionMetadata } from './session-store/session-store';

/** The part of an account a session is created for. */
export type SessionOwner = Pick<AuthenticatedSessionUser, 'id' | 'username'>;

const DEFAULT_EXPIRATION_HOURS = 24;
const MAX_EXPIRATION_HOURS = 168; // 7 days

@Injectable()
export class SessionService implements OnModuleInit {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    @Inject(SESSION_STORE) private readonly store: SessionStore,
    private readonly tokenHashService: TokenHashService,
    private readonly metricsService: MetricsService,
    private readonly cronTimer: CronTimer,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  onModuleInit(): void {
    // The count only feeds a metric, so startup does not wait for Valkey, which may be slow or unreachable.
    this.store.countActive().then(
      (count) => this.metricsService.authActiveSessions.set(count),
      (error: NodeJS.ErrnoException) => {
        // Log only the message: Valkey AUTH errors carry the password in `error.command.args`.
        this.logger.warn(
          isValkeyUnavailableError(error)
            ? 'Could not count active sessions: Valkey is unreachable. Sign-in and signed-in requests answer 503 ' +
                'until it is back'
            : `Could not count active sessions in the session store (${error.message || error.code})`,
        );
      },
    );
  }

  async createSession(user: SessionOwner, metadata?: SessionMetadata): Promise<string> {
    const token = this.generateSessionToken();
    const hashedToken = this.tokenHashService.hashToken(token);
    const expiresIn = Math.min(metadata?.expiresIn || DEFAULT_EXPIRATION_HOURS * 3600, MAX_EXPIRATION_HOURS * 3600);
    const expiresAt = new Date(Date.now() + expiresIn * 1000);

    await this.store.createSession(hashedToken, user.id, metadata, expiresAt);
    this.metricsService.authActiveSessions.inc();
    this.logger.log(`Created session for user ${user.id} (${user.username}), expires at ${expiresAt.toISOString()}`);
    return token;
  }

  async validateSession(token: string): Promise<AuthenticatedSessionUser | null> {
    if (!token) return null;
    return this.store.validateSession(token);
  }

  async authenticateSession(token: string) {
    return token ? this.store.authenticateSession(token) : null;
  }

  async refreshSession(token: string): Promise<string | null> {
    if (!token) return null;
    const newToken = this.generateSessionToken();
    const newHashedToken = this.tokenHashService.hashToken(newToken);
    const newExpiresAt = new Date(Date.now() + DEFAULT_EXPIRATION_HOURS * 3600 * 1000);
    const success = await this.store.rotateSession(token, newHashedToken, newExpiresAt);
    if (!success) return null;
    this.logger.log('Refreshed session');
    return newToken;
  }

  async revokeSession(token: string): Promise<void> {
    if (!token) return;
    const wasActive = await this.store.revokeSession(token);
    if (wasActive) this.metricsService.authActiveSessions.dec();
    this.logger.log('Revoked session');
  }

  /** Ends every session of the user, or every other one when `exceptSessionId` names the session to keep. */
  async revokeAllUserSessions(userId: number, exceptSessionId?: string): Promise<void> {
    const activeCount = await this.store.revokeAllUserSessions(userId, exceptSessionId);
    if (activeCount > 0) this.metricsService.authActiveSessions.dec(activeCount);
    this.logger.log(`Revoked sessions for user ${userId}`);
  }

  /**
   * Removes what the session store still holds of a deleted account (device, IP address). Such a session signs nobody
   * in any more and expires on its own, so a failure is only logged: the deletion is already done. False after a failure.
   */
  async removeSessionsOfDeletedUser(userId: number): Promise<boolean> {
    try {
      await this.revokeAllUserSessions(userId);
      return true;
    } catch (error) {
      // Only the message: Valkey AUTH errors carry the password in `error.command.args`.
      this.logger.warn(`Could not remove the sessions of deleted user ${userId}: ${(error as Error).message}`);
      return false;
    }
  }

  @Cron(CronExpression.EVERY_6_HOURS)
  async cleanupExpiredSessions(): Promise<void> {
    await this.cronTimer.time('session_cleanup', async () => {
      const result = await this.store.cleanupExpired();
      if (result !== null) {
        this.metricsService.authActiveSessions.set(result.remainingActive);
      }
    });
  }

  /** Starts the session of an SSO sign-in; a sign-in through a provider is audited as `sso_login`. */
  async createSsoSession(
    user: SessionOwner,
    metadata: SessionMetadata,
    origin: AuditOrigin,
    providerId?: number,
  ): Promise<string> {
    const token = await this.createSession(user, metadata);
    if (providerId) await this.audit.record(identityAuditEvent('sso_login', origin, { id: user.id }, { providerId }));
    return token;
  }

  /**
   * Ends the login in the web framework (Passport's logout), then audits the logout. `origin` is taken before:
   * Passport clears the request's user.
   */
  async endLogin(origin: AuditOrigin, endFrameworkLogin: () => Promise<void>): Promise<void> {
    await endFrameworkLogin();
    await this.audit.record(identityAuditEvent('logout', origin, { id: origin.actor.id }));
  }

  async getLogoutSession(token: string) {
    return token ? this.store.getLogoutSession(token) : null;
  }

  async revokeLogoutSession(id: string): Promise<void> {
    if (await this.store.revokeLogoutSession(id)) this.metricsService.authActiveSessions.dec();
  }

  async getSsoContext(token: string) {
    return token ? this.store.getSsoContext(token) : null;
  }

  async compareAndSetSsoContext(id: string, expected: SsoSessionContext, next: SsoSessionContext): Promise<boolean> {
    return this.store.compareAndSetSsoContext(id, expected, next);
  }

  async revokeSsoSessionsOnce(selector: SsoSessionSelector, receipt: SsoLogoutReceipt): Promise<boolean> {
    const result = await this.store.revokeSsoSessionsOnce(selector, receipt);
    if (result.count) this.metricsService.authActiveSessions.dec(result.count);
    return result.fresh;
  }

  async revokeSsoSessions(selector: SsoSessionSelector): Promise<number> {
    const count = await this.store.revokeSsoSessions(selector);
    if (count) this.metricsService.authActiveSessions.dec(count);
    return count;
  }

  async getUserSessions(userId: number): Promise<UserSessionSummary[]> {
    return this.store.getUserSessions(userId);
  }

  async getSessionStats(): Promise<SessionStats> {
    return this.store.getStats();
  }

  private generateSessionToken(): string {
    return randomBytes(32).toString('base64url');
  }
}
