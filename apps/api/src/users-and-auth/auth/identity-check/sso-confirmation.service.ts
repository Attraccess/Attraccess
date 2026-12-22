import { AuthenticationType, type SSOProviderType } from '@attraccess/application-models';
import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AUDIT_RECORDER, AuditRecorder, auditOriginOf } from '../../../audit/recorder/audit-event';
import { AUTH_COOKIE_NAME } from '../../../common/services/cookie-config.service';
import { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { SettingsService } from '../../../settings/settings.service';
import { AuthService } from '../auth.service';
import { SESSION_STORE, type SessionStore } from '../session-store/session-store';
import { SessionService } from '../session.service';
import { approvedSsoRedirect, withoutSignInParams } from '../sso/sso-redirect-target';
import { failedIdentityCheckEvent } from './identity-check-audit';
import type { PendingSsoIdentityCheck, SsoIdentityCheckBinding } from './sso-identity-check-request';

/** How long a confirmed SSO sign-in can be used for a change. */
export const SSO_CONFIRMATION_TTL_MS = 10 * 60 * 1000;

/** Query parameter the account page gets back: `confirmed` or an error code. It is information, never proof. */
const RESULT_PARAM = 'identityCheck';

/**
 * Lets an SSO user prove themselves by signing in at their provider again. The round trip shares the login and
 * callback routes with sign-in, but it never creates a session, an account or a link. A confirmation is kept on the
 * server for one user and session, can be used once and expires.
 */
@Injectable()
export class SsoConfirmationService {
  private readonly logger = new Logger(SsoConfirmationService.name);

  constructor(
    private readonly sessionService: SessionService,
    private readonly authService: AuthService,
    @Inject(SESSION_STORE) private readonly store: SessionStore,
    private readonly approvedOrigins: ApprovedOriginsService,
    private readonly settingsService: SettingsService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private key(userId: number, sessionId: string): string {
    return `identity-check:sso:${userId}:${sessionId}`;
  }

  /**
   * The user and session a new round trip is bound to. The browser navigates here, so only the session cookie counts,
   * and that cookie never comes along from another website.
   */
  async begin(request: Request, providerType: SSOProviderType, providerId: number): Promise<SsoIdentityCheckBinding> {
    const token = (request.cookies as Record<string, string | undefined> | undefined)?.[AUTH_COOKIE_NAME];
    const authenticated = token ? await this.sessionService.authenticateSession(token) : null;
    if (!authenticated || authenticated.user.isDisabled) {
      throw new ForbiddenException('SsoConfirmationNotSignedIn');
    }
    const link = await this.authService.findSSOAuthenticationDetail(authenticated.user.id);
    if (link?.providerType !== providerType || link.providerId !== providerId) {
      throw new ForbiddenException('SsoConfirmationMismatch');
    }
    return { userId: authenticated.user.id, sessionId: authenticated.session.id };
  }

  /** Ends a round trip the provider answered: stores the confirmation when it is the account's own SSO identity. */
  async finish(check: PendingSsoIdentityCheck, request: Request, response: Response): Promise<void> {
    const { userId, sessionId, identity } = check;
    const isOwnIdentity =
      identity !== undefined &&
      (await this.authService.validateAuthenticationDetails(userId, {
        type: AuthenticationType.SSO,
        details: identity,
      }));
    if (!isOwnIdentity) {
      this.logger.warn(`SSO identity check of user ${userId} was answered with a different SSO account`);
      await this.recordFailure(check, request, 'sso_mismatch');
      return this.returnToAccount(check, request, response, 'SsoConfirmationMismatch');
    }

    const key = this.key(userId, sessionId);
    // The store only inserts, so an older confirmation makes room for the new expiry.
    await this.store.takeLogoutState(key);
    await this.store.putEphemeralState(key, 'confirmed', Date.now() + SSO_CONFIRMATION_TTL_MS);
    return this.returnToAccount(check, request, response, 'confirmed');
  }

  /** Ends a round trip that brought no identity: the provider refused, the user cancelled or the answer is invalid. */
  async fail(check: PendingSsoIdentityCheck, request: Request, response: Response): Promise<void> {
    await this.recordFailure(check, request, 'sso_failed');
    return this.returnToAccount(check, request, response, 'SsoConfirmationFailed');
  }

  private async recordFailure(
    { userId, identity }: PendingSsoIdentityCheck,
    request: Request,
    reason: 'sso_mismatch' | 'sso_failed',
  ): Promise<void> {
    // A SAML answer is a cross-site POST without the session cookie: the signed state names the user.
    const origin = auditOriginOf({
      user: { id: userId, authenticationMethod: 'session' },
      ip: request.ip,
      headers: request.headers,
    });
    await this.audit.record(
      failedIdentityCheckEvent(userId, origin, 'sso', reason, identity ? { providerId: identity.providerId } : {}),
    );
  }

  /** Sends the browser back to the approved page it came from, or the account page, with the result. */
  async returnToAccount(
    check: PendingSsoIdentityCheck,
    request: Request,
    response: Response,
    result: 'confirmed' | 'SsoConfirmationMismatch' | 'SsoConfirmationFailed',
  ): Promise<void> {
    const accountPage = async () => {
      const url = await this.settingsService.getUrl();
      return url ? `${url.replace(/\/+$/, '')}/account` : undefined;
    };
    const target =
      (await approvedSsoRedirect(check.redirectTo, request, this.approvedOrigins, accountPage)) ??
      (await accountPage());
    if (!target) throw new ForbiddenException(result);
    response.redirect(withoutSignInParams(target, { [RESULT_PARAM]: result }));
  }

  async isConfirmed(userId: number, sessionId: string): Promise<boolean> {
    return (await this.store.getEphemeralState(this.key(userId, sessionId))) !== null;
  }

  /** Uses up the confirmation; of concurrent requests only one gets it. */
  async consume(userId: number, sessionId: string): Promise<boolean> {
    return (await this.store.takeLogoutState(this.key(userId, sessionId))) !== null;
  }
}
