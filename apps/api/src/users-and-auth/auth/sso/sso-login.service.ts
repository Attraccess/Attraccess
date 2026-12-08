import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { SSOProviderType } from '@attraccess/application-models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { SettingsService } from '../../../settings/settings.service';
import { getRedirectToFromRequest } from './oidc/oidc-cookie-state-store';
import { approvedSsoRedirect } from './sso-redirect-target';
import type { SSOSamlRequest } from './saml/saml.types';
import { MetricsService } from '../../../metrics/metrics.service';
import { UserDisabledException } from '../errors/userDisabled.exception';
import { recordSsoLoginFailure } from './sso-metrics';

import { identityAuditEvent } from '../../../audit/policies/identity';

import { AUDIT_RECORDER, AuditRecorder, auditActorOf } from '../../../audit/recorder/audit-event';

import { SessionService } from '../session.service';

import { SsoSessionRequest } from './sso-session-request';

/** Callback parameters that belong to a sign-in that went on; a refused one must not carry them back. */
const SIGN_IN_PARAMS = ['accountLinking', 'email', 'ssoLinkToken'];

/** The session an SSO sign-in ends in; the session service audits it. */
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
    if (!redirectTo) throw new UserDisabledException();
    const target = new URL(redirectTo);
    SIGN_IN_PARAMS.forEach((name) => target.searchParams.delete(name));
    target.searchParams.set('ssoError', new UserDisabledException().message);
    response.redirect(target.toString());
  }

  /** Where an OIDC callback sends the browser: the address from the verified state, if its origin is approved. */
  oidcRedirect(request: AuthenticatedRequest, redirectToQuery: string | undefined): Promise<string | undefined> {
    const requested = getRedirectToFromRequest(request as unknown as Record<string, unknown>, redirectToQuery);
    return approvedSsoRedirect(requested, request as unknown as Request, this.approvedOrigins, this.applicationUrl);
  }

  /**
   * Where a SAML callback sends the browser: the address remembered in this browser's verified sign-in cookie if its
   * origin is approved, otherwise the application URL.
   */
  async samlRedirect(request: AuthenticatedRequest): Promise<string | undefined> {
    const requested = (request as unknown as SSOSamlRequest).ssoSamlOptions?.loginState?.redirectTo;
    const approved = await approvedSsoRedirect(
      requested,
      request as unknown as Request,
      this.approvedOrigins,
      this.applicationUrl,
    );
    return approved || this.applicationUrl();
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
