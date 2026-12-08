import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { SSOProviderType } from '@attraccess/application-models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { SettingsService } from '../../../settings/settings.service';
import { ssoCallbackRedirect, withoutSignInParams } from './sso-redirect-target';
import { MetricsService } from '../../../metrics/metrics.service';
import { UserDisabledException } from '../errors/userDisabled.exception';
import { recordSsoLoginFailure } from './sso-metrics';

import { identityAuditEvent } from '../../../audit/policies/identity';

import { AUDIT_RECORDER, AuditRecorder, auditActorOf } from '../../../audit/recorder/audit-event';

import { SessionService } from '../session.service';

import { SsoSessionRequest } from './sso-session-request';

/**
 * How an SSO callback ends: the session it creates (the session service audits it), the vetted address the browser
 * goes back to, or the refusal of a disabled account.
 */
@Injectable()
export class SsoLoginService {
  constructor(
    private readonly sessionService: SessionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly metricsService: MetricsService,
    private readonly approvedOrigins: ApprovedOriginsService,
    private readonly settingsService: SettingsService,
  ) {}

  private readonly logger = new Logger(SsoLoginService.name);

  async createSession(request: AuthenticatedRequest, providerId?: number): Promise<string> {
    const metadata = {
      userAgent: request.headers['user-agent'],
      ipAddress: request.ip || request.connection.remoteAddress,
      ssoContext: (request as unknown as SsoSessionRequest).ssoSessionContext,
    };
    return this.sessionService.createSsoSession(request.user, metadata, this.originOf(request), providerId);
  }

  /**
   * Refuses the SSO sign-in of a disabled account (ATT-1549): no session, a failure metric and an audit event. The
   * browser goes back to the vetted target with `ssoError=UserDisabledException`; without one the answer is a 403.
   */
  async refuseDisabled(
    request: AuthenticatedRequest,
    response: Response,
    providerType: SSOProviderType,
    redirectTo: string | undefined,
    providerId: number | undefined,
  ): Promise<void> {
    this.logger.debug(`Refused SSO sign-in of disabled user ${request.user.id}`);
    recordSsoLoginFailure(this.metricsService, providerType, 'user_disabled', this.logger);
    await this.audit.record(
      identityAuditEvent(
        'sso_login',
        this.originOf(request),
        { id: request.user.id },
        { ...(providerId ? { providerId } : {}), reason: 'account_disabled' },
        'failed',
      ),
    );
    const refusal = new UserDisabledException();
    let target: string | undefined;
    try {
      target = redirectTo ? withoutSignInParams(redirectTo, { ssoError: refusal.message }) : undefined;
    } catch {
      // a malformed configured application URL: answer the refusal itself instead of a server error
    }
    if (!target) throw refusal;
    response.redirect(target);
  }

  /** Where an OIDC callback sends the browser; see {@link ssoCallbackRedirect}. */
  oidcRedirect(request: AuthenticatedRequest, redirectToQuery: string | undefined): Promise<string | undefined> {
    return this.callbackRedirect(SSOProviderType.OIDC, request, redirectToQuery);
  }

  /** Where a SAML callback sends the browser; see {@link ssoCallbackRedirect}. */
  samlRedirect(request: AuthenticatedRequest): Promise<string | undefined> {
    return this.callbackRedirect(SSOProviderType.SAML, request, undefined);
  }

  private callbackRedirect(type: SSOProviderType, request: AuthenticatedRequest, redirectToQuery: string | undefined) {
    return ssoCallbackRedirect(
      type,
      request as unknown as Request,
      redirectToQuery,
      this.approvedOrigins,
      this.applicationUrl,
    );
  }

  private readonly applicationUrl = async (): Promise<string | undefined> =>
    (await this.settingsService.getUrl()) || undefined;

  private originOf(request: AuthenticatedRequest) {
    return {
      actor: auditActorOf(request.user),
      request: { ipAddress: request.ip || request.connection.remoteAddress, userAgent: request.headers['user-agent'] },
    };
  }
}
