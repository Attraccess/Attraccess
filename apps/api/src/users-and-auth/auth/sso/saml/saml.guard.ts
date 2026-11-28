import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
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
} from '../errors';
import { LicenseModuleType, LicenseService } from '../../../../license/license.service';
import { SAML_REDIRECT_TO_MAX_LENGTH, SamlLoginState, SSOSamlRequest } from './saml.types';
import { SamlLoginCookie } from './saml-login-cookie';
import { MetricsService } from '../../../../metrics/metrics.service';
import { recordSsoLoginFailure } from '../sso-metrics';

@Injectable()
export class SSOSamlGuard implements CanActivate {
  private readonly logger = new Logger(SSOSamlGuard.name);

  constructor(
    private readonly ssoService: SSOService,
    private readonly settingsService: SettingsService,
    private readonly licenseService: LicenseService,
    private readonly metricsService: MetricsService,
    private readonly loginCookie: SamlLoginCookie,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    this.logger.debug('SAML Guard activation attempted');
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse<Response>();
    const isCallback = new URL(req.url, 'http://placeholder').pathname.endsWith('/callback');
    // Single use: the callback clears the sign-in cookie whatever happens next.
    const answeredLogin = isCallback ? this.loginCookie.take(req, res) : null;

    try {
      await this.licenseService.verifyLicense({ modules: [LicenseModuleType.SSO] });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'SSO not permitted by license';
      this.logger.warn(`Blocking SSO request due to license: ${reason}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      throw new ForbiddenException('SSO is not permitted by the current license');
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
      : this.startLogin(req, res, providerId, requestURL, url);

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
  private startLogin(req: Request, res: Response, providerId: number, requestURL: URL, appUrl: string): SamlLoginState {
    const rawRedirect = requestURL.searchParams.get('redirectTo');
    let redirectTo: string;
    try {
      redirectTo = rawRedirect ? new URL(rawRedirect, appUrl).toString() : appUrl;
      if (redirectTo.length > SAML_REDIRECT_TO_MAX_LENGTH) throw new Error('redirectTo is too long');
    } catch {
      this.logger.warn(`Invalid redirectTo provided: ${rawRedirect ?? 'undefined'}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'guard_rejected', this.logger);
      throw new BadRequestException('Invalid redirectTo parameter');
    }

    const state = this.loginCookie.start(res, providerId, redirectTo);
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
    const body = req.body as { RelayState?: unknown; SAMLResponse?: unknown } | undefined;
    const relayState = typeof body?.RelayState === 'string' ? body.RelayState : undefined;
    let problem: string | undefined;
    // SamlLoginCookie.take has already logged why there is no valid cookie.
    if (!state) problem = undefined;
    else if (state.providerId !== providerId) problem = `cookie is for provider ${state.providerId}`;
    else if (relayState !== state.relayState) problem = 'RelayState does not match the sign-in cookie';
    // Without a SAMLResponse passport-saml would start a new sign-in from the callback.
    else if (typeof body?.SAMLResponse !== 'string' || body.SAMLResponse === '') problem = 'no SAMLResponse posted';
    if (problem || !state) {
      if (problem) this.logger.warn(`Rejecting SAML callback for provider ${providerId}: ${problem}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'invalid_assertion', this.logger);
      throw new UnauthorizedException('This SAML sign-in was not started in this browser or has expired');
    }
    return state;
  }
}
