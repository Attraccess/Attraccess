import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { SettingsService } from '../../../../settings/settings.service';
import { SSOService } from '../sso.service';
import { SSOProviderType } from '@attraccess/application-models';
import {
  InvalidSSOProviderIdException,
  InvalidSSOProviderTypeException,
  SSOProviderNotFoundException,
  SsoNotLicensedException,
} from '../errors';
import { LicenseError, LicenseModuleType, LicenseService } from '../../../../license/license.service';
import { LicenseRefusedException } from '../../../../license/license-refused.exception';
import { SAML_REDIRECT_TO_MAX_LENGTH, SamlLoginState, SSOSamlRequest } from './saml.types';
import { SamlLoginCookie } from './saml-login-cookie';
import { MetricsService } from '../../../../metrics/metrics.service';
import { recordSsoLoginFailure } from '../sso-metrics';
import {
  SSO_IDENTITY_CHECK_PURPOSE,
  SSO_PURPOSE_PARAM,
  markSsoIdentityCheck,
} from '../../identity-check/sso-identity-check-request';
import { SsoConfirmationService } from '../../identity-check/sso-confirmation.service';

/** True when the URL's query carries a SAML protocol message, which passport-saml would act on. */
const carriesSamlMessage = (url: URL) => url.searchParams.has('SAMLRequest') || url.searchParams.has('SAMLResponse');

@Injectable()
export class SSOSamlGuard implements CanActivate {
  private readonly logger = new Logger(SSOSamlGuard.name);

  constructor(
    private readonly ssoService: SSOService,
    private readonly settingsService: SettingsService,
    private readonly licenseService: LicenseService,
    private readonly metricsService: MetricsService,
    private readonly loginCookie: SamlLoginCookie,
    private readonly confirmation: SsoConfirmationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    this.logger.debug('SAML Guard activation attempted');
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse<Response>();
    const isCallback = new URL(req.url, 'http://placeholder').pathname.endsWith('/callback');
    // Single use: the callback clears the sign-in cookie whatever happens next.
    const answeredLogin = isCallback ? this.loginCookie.take(req, res) : null;
    // Kept for SsoSignInFailureFilter: a refusal below still has to bring the browser back to the remembered page.
    if (isCallback) (req as SSOSamlRequest).answeredLogin = answeredLogin;

    try {
      await this.licenseService.verifyLicense({ modules: [LicenseModuleType.SSO] });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'SSO not permitted by license';
      this.logger.warn(`Blocking SSO request due to license: ${reason}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      if (error instanceof LicenseError) throw new LicenseRefusedException(error);
      throw new SsoNotLicensedException();
    }

    const url = await this.settingsService.getUrl();
    if (!url) {
      this.logger.error('Application URL not configured. Cannot construct URLs.');
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      return false;
    }

    const requestURL = new URL(url + req.url);
    const urlPathParts = requestURL.pathname.split('/');
    const [, providerIdString, ssoType] = urlPathParts.reverse();
    const providerId = parseInt(providerIdString, 10);

    if (isNaN(providerId)) {
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      throw new InvalidSSOProviderIdException();
    }

    if (ssoType !== SSOProviderType.SAML) {
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      throw new InvalidSSOProviderTypeException();
    }

    const provider = await this.ssoService.getProviderByTypeAndIdWithConfiguration(ssoType, providerId);
    if (!provider || !provider.samlConfiguration) {
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      throw new SSOProviderNotFoundException();
    }

    const callbackURL = new URL(url);
    callbackURL.pathname = `/api/auth/sso/${ssoType}/${providerId}/callback`;

    const loginState = isCallback
      ? this.verifyAnsweredLogin(req, answeredLogin, providerId)
      : await this.startLogin(req, res, providerId, requestURL, url);
    if (isCallback && loginState.identityCheck) {
      markSsoIdentityCheck(req, { ...loginState.identityCheck, redirectTo: loginState.redirectTo });
    }

    const samlRequest = req as SSOSamlRequest;
    samlRequest.ssoSamlOptions = {
      phase: isCallback ? 'callback' : 'login',
      providerId,
      samlConfiguration: provider.samlConfiguration,
      callbackUrl: callbackURL.toString(),
      loginState,
    };
    this.logger.debug(
      `Prepared per-request SAML options for provider ${providerId} with callback ${callbackURL.toString()}`,
    );

    return true;
  }

  /** Starts a sign-in bound to this browser; the IdP gets an opaque RelayState handle, never the redirect address. */
  private async startLogin(
    req: Request,
    res: Response,
    providerId: number,
    requestURL: URL,
    appUrl: string,
  ): Promise<SamlLoginState> {
    if (carriesSamlMessage(requestURL)) {
      // passport-saml would process the message instead of starting a sign-in.
      this.logger.warn('Refusing a SAML login start that carries a SAML message in its query');
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      throw new BadRequestException('Unexpected SAML message');
    }
    const rawRedirect = requestURL.searchParams.get('redirectTo');
    let redirectTo: string;
    try {
      redirectTo = rawRedirect ? new URL(rawRedirect, appUrl).toString() : appUrl;
      if (redirectTo.length > SAML_REDIRECT_TO_MAX_LENGTH) throw new Error('redirectTo is too long');
    } catch {
      this.logger.warn(`Invalid redirectTo provided: ${(rawRedirect ?? 'undefined').slice(0, 200)}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      throw new BadRequestException('Invalid redirectTo parameter');
    }

    const isIdentityCheck = requestURL.searchParams.get(SSO_PURPOSE_PARAM) === SSO_IDENTITY_CHECK_PURPOSE;
    const identityCheck = isIdentityCheck
      ? await this.confirmation.begin(req, SSOProviderType.SAML, providerId)
      : undefined;
    const state = this.loginCookie.start(res, providerId, redirectTo, identityCheck);
    // passport-saml sends req.query.RelayState. Express 5 parses req.query anew on each read, so the handle is set
    // as the request's own property.
    Object.defineProperty(req, 'query', {
      value: { ...(req.query as Record<string, unknown>), RelayState: state.relayState },
      configurable: true,
      enumerable: true,
      writable: true,
    });
    return state;
  }

  /**
   * Accepts a callback only for the sign-in this browser started with this provider, answered with the RelayState
   * handle it was given. Runs before passport, so nothing about the assertion is processed otherwise.
   */
  private verifyAnsweredLogin(req: Request, state: SamlLoginState | null, providerId: number): SamlLoginState {
    const body = req.body as { RelayState?: unknown; SAMLResponse?: unknown; SAMLRequest?: unknown } | undefined;
    const relayState = typeof body?.RelayState === 'string' ? body.RelayState : undefined;
    // SamlLoginCookie.take has already logged why there is no valid cookie, so only the other problems are named.
    let problem: string | undefined;
    if (state && state.providerId !== providerId) problem = `cookie is for provider ${state.providerId}`;
    else if (state && relayState !== state.relayState) problem = 'RelayState does not match the sign-in cookie';
    // passport-saml reads query messages first and treats a missing SAMLResponse as a new sign-in, so only a posted
    // SAMLResponse may reach it.
    else if (state && (typeof body?.SAMLResponse !== 'string' || body.SAMLResponse === ''))
      problem = 'no SAMLResponse posted';
    else if (state && (body?.SAMLRequest !== undefined || carriesSamlMessage(new URL(req.url, 'http://placeholder'))))
      problem = 'unexpected SAML message besides the posted SAMLResponse';
    if (problem || !state) {
      if (problem) this.logger.warn(`Rejecting SAML callback for provider ${providerId}: ${problem}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'invalid_assertion', this.logger);
      throw new UnauthorizedException('This SAML sign-in was not started in this browser or has expired');
    }
    return state;
  }
}
