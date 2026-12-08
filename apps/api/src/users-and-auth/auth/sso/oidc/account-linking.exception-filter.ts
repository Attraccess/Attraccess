import { ExceptionFilter, Catch, ArgumentsHost, Logger, Optional } from '@nestjs/common';
import { Request, Response } from 'express';
import { AccountLinkingRequiredException } from './exceptions/account-linking-required.exception';
import { SSOLinkTokenService } from '../link-token.service';
import { ssoCallbackRedirect } from '../sso-redirect-target';
import { MetricsService } from '../../../../metrics/metrics.service';
import { recordSsoLoginFailure } from '../sso-metrics';
import { ApprovedOriginsService } from '../../../../common/security/approved-origins.service';
import { SSOProviderType } from '@attraccess/application-models';
import { SettingsService } from '../../../../settings/settings.service';

@Catch(AccountLinkingRequiredException)
export class AccountLinkingExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(AccountLinkingExceptionFilter.name);

  constructor(
    private readonly linkTokenService: SSOLinkTokenService,
    private readonly metricsService: MetricsService,
    // optional: vets redirect candidates; without it they are ignored and the configured URL or JSON is used
    @Optional() private readonly approvedOrigins?: ApprovedOriginsService,
    // optional: supplies the fallback URL; without it a callback with no approved redirect gets JSON
    @Optional() private readonly settingsService?: SettingsService,
  ) {}

  /**
   * The redirect carries the link token, so it goes only to a vetted address (see {@link ssoCallbackRedirect});
   * without approved origins every candidate is ignored and the configured URL or JSON is used.
   */
  private redirectTarget(request: Request, providerType: SSOProviderType): Promise<string | undefined> {
    return ssoCallbackRedirect(
      providerType,
      request,
      request.query.redirectTo as string | undefined,
      this.approvedOrigins,
      async () => (await this.settingsService?.getUrl()) || undefined,
    );
  }

  async catch(exception: AccountLinkingRequiredException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest() as Request;

    this.logger.log(`Account linking required for email: ${exception.email}`);
    recordSsoLoginFailure(this.metricsService, exception.providerType, 'linking_failed', this.logger);

    const redirectTo = await this.redirectTarget(request, exception.providerType);
    this.logger.debug('Original query: ', request.query);

    if (redirectTo) {
      // Redirect to frontend with account linking data
      const frontendUrl = new URL(redirectTo);
      // Clear any existing parameters and set account linking parameters
      frontendUrl.search = '';
      const linkToken = await this.linkTokenService.issue({
        email: exception.email,
        providerId: exception.providerId,
        providerType: exception.providerType,
        ssoSubject: exception.externalId,
      });
      frontendUrl.searchParams.set('accountLinking', 'required');
      frontendUrl.searchParams.set('ssoLinkToken', linkToken);
      // Email is provided only for UX display and must not be trusted by the client
      frontendUrl.searchParams.set('email', exception.email);

      this.logger.log(`Redirecting to frontend for account linking: ${frontendUrl.origin}${frontendUrl.pathname}`);
      return response.redirect(frontendUrl.toString());
    }

    // Fallback: return JSON if no redirect URL
    const linkToken = await this.linkTokenService.issue({
      email: exception.email,
      providerId: exception.providerId,
      providerType: exception.providerType,
      ssoSubject: exception.externalId,
    });
    response.status(400).json({
      error: 'AccountLinkingRequired',
      message: 'Account linking required',
      email: exception.email,
      linkToken,
    });
  }
}
