import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger, UnauthorizedException } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { createGlobalExceptionFilter } from '../../../exceptions/global-exception-filter';
import { LicenseRefusedException } from '../../../license/license-refused.exception';
import { SettingsService } from '../../../settings/settings.service';
import { UserDisabledException } from '../errors/userDisabled.exception';
import {
  pendingSsoIdentityCheck,
  SSO_IDENTITY_CHECK_PURPOSE,
  SSO_PURPOSE_PARAM,
} from '../identity-check/sso-identity-check-request';
import {
  InvalidSSOProviderIdException,
  InvalidSSOProviderTypeException,
  SsoNotLicensedException,
  SSOProviderNotFoundException,
} from './errors';
import { getRedirectToFromRequest, OidcCookieStateStore } from './oidc/oidc-cookie-state-store';
import { oneLogLine } from './one-log-line';
import { SamlLoginCookie } from './saml/saml-login-cookie';
import { SamlResponseRejectedException } from './saml/saml-response-check';
import type { SamlLoginState, SSOSamlRequest } from './saml/saml.types';
import { approvedSsoRedirect, withoutSignInParams } from './sso-redirect-target';

/** The `ssoError` values of a failed SSO sign-in; the sign-in page has a text for each. */
export type SsoSignInFailure = 'SsoSignInCancelled' | 'SsoSignInUnavailable' | 'SsoSignInFailed';

/**
 * The SAML status codes that mean the person cancelled or the identity provider said no. Only the quoted value: it is
 * matched against a text anyone can post, so nothing in front of it may make the search start over.
 */
const SAML_DENIED_STATUS = /["']urn:oasis:names:tc:SAML:2\.0:status:(?:RequestDenied|AuthnFailed)["']/;

/** Which route was called, read from its path: the provider type, and whether it starts or answers a sign-in. */
interface SsoRoute {
  isSaml: boolean;
  isCallback: boolean;
}

/** What the signed cookie of this browser says about the sign-in a callback answers. */
interface AnsweredSignIn {
  redirectTo?: string;
  isIdentityCheck: boolean;
}

/**
 * Brings the browser back to the sign-in page after a failed SSO sign-in, with one fixed `ssoError` code, instead of
 * showing it the JSON answer. The reason goes to the server log only: nothing the provider sent reaches the URL.
 *
 * Identity checks and the refusal of a disabled account keep their own answers, and without an application URL or an
 * approved address the answer stays as it was. Failure metrics are recorded where the sign-in fails, not here.
 */
@Catch()
export class SsoSignInFailureFilter implements ExceptionFilter {
  private readonly logger = new Logger(SsoSignInFailureFilter.name);

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly stateStore: OidcCookieStateStore,
    private readonly loginCookie: SamlLoginCookie,
    private readonly approvedOrigins: ApprovedOriginsService,
    private readonly settingsService: SettingsService,
  ) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const route = {
      isSaml: /\/saml\//i.test(request.path),
      isCallback: !request.path.endsWith('/login'),
    };
    const target = await this.signInPage(exception, route, request, response);
    // Built here: the HTTP adapter it answers with need not exist yet when this filter is constructed.
    if (!target) return void createGlobalExceptionFilter(this.adapterHost).catch(exception, host);
    response.redirect(target);
  }

  /** Where a failed sign-in goes back to, or undefined when the exception keeps its own answer. */
  private async signInPage(
    exception: unknown,
    route: SsoRoute,
    request: Request,
    response: Response,
  ): Promise<string | undefined> {
    if (exception instanceof UserDisabledException || response.headersSent) return undefined;
    const answered = this.answeredSignIn(route, request, response);
    if (answered.isIdentityCheck) return undefined;

    const failure = this.classify(exception, route, request);
    this.log(failure, exception, request);
    try {
      const applicationUrl = async () => (await this.settingsService.getUrl()) || undefined;
      const address =
        (await approvedSsoRedirect(answered.redirectTo, request, this.approvedOrigins, applicationUrl)) ??
        (await applicationUrl());
      return address ? withoutSignInParams(address, { ssoError: failure }) : undefined;
    } catch (error) {
      this.logger.warn(`No page to return to after a failed SSO sign-in: ${(error as Error).message}`);
      return undefined;
    }
  }

  private answeredSignIn(route: SsoRoute, request: Request, response: Response): AnsweredSignIn {
    const isCheck = !!pendingSsoIdentityCheck(request);
    const query = request.query as Record<string, unknown>;
    const asked = typeof query.redirectTo === 'string' ? query.redirectTo : undefined;

    if (!route.isCallback) {
      return { redirectTo: asked, isIdentityCheck: query[SSO_PURPOSE_PARAM] === SSO_IDENTITY_CHECK_PURPOSE };
    }
    if (route.isSaml) {
      const login: SamlLoginState | null =
        (request as SSOSamlRequest).answeredLogin !== undefined
          ? ((request as SSOSamlRequest).answeredLogin as SamlLoginState | null)
          : this.loginCookie.take(request, response);
      return { redirectTo: login?.redirectTo, isIdentityCheck: isCheck || !!login?.identityCheck };
    }
    // Only the signed state cookie that belongs to this answer; its handle must match `state`.
    const appState = this.stateStore.answeredAppState(request);
    if (appState) this.stateStore.clear(response);
    return {
      redirectTo:
        getRedirectToFromRequest(request as unknown as Record<string, unknown>) ?? appState?.redirectTo ?? asked,
      isIdentityCheck: isCheck || !!appState?.identityCheck,
    };
  }

  private classify(exception: unknown, route: SsoRoute, request: Request): SsoSignInFailure {
    if (
      exception instanceof SSOProviderNotFoundException ||
      exception instanceof InvalidSSOProviderIdException ||
      exception instanceof InvalidSSOProviderTypeException ||
      exception instanceof SsoNotLicensedException ||
      exception instanceof LicenseRefusedException
    ) {
      return 'SsoSignInUnavailable';
    }
    if (route.isCallback && exception instanceof UnauthorizedException) {
      if (!route.isSaml && request.query.error === 'access_denied') return 'SsoSignInCancelled';
      // Read unverified: it only picks the text of a response that is refused either way.
      if (exception instanceof SamlResponseRejectedException && SAML_DENIED_STATUS.test(postedSamlResponse(request))) {
        return 'SsoSignInCancelled';
      }
    }
    return 'SsoSignInFailed';
  }

  /** The reason, for the server log: this filter answers, so nothing else would write it down. */
  private log(failure: SsoSignInFailure, exception: unknown, request: Request): void {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const { error, error_description: description } = request.query as Record<string, unknown>;
    // The provider (or anyone calling the callback) chooses these texts, and passport puts them into the exception's
    // message too.
    const providerAnswer = error ? ` Provider answered ${oneLogLine(JSON.stringify({ error, description }))}.` : '';
    // Passport's own refusals (wrong issuer, expired ID token, …) end in a bare 401; only `authInfo` says why.
    const { message: refusal } = (request as { authInfo?: { message?: unknown } }).authInfo ?? {};
    const why = typeof refusal === 'string' && !error ? ` ${oneLogLine(refusal)}` : '';
    const reason = oneLogLine(String(exception));
    const message = `SSO sign-in failed (${failure}) on ${request.method} ${request.path}: ${reason}.${why}${providerAnswer}`;
    if (status >= 500) this.logger.error(message, stackOf(exception));
    else this.logger.warn(message);
  }
}

/** The stack of an error, whose first lines repeat its message: that part goes on one line like above. */
function stackOf(exception: unknown): string | undefined {
  const { stack, message } = (exception ?? {}) as Partial<Error>;
  return message ? stack?.replace(message, () => oneLogLine(message)) : stack;
}

function postedSamlResponse(request: Request): string {
  const posted = (request.body as { SAMLResponse?: unknown } | undefined)?.SAMLResponse;
  return typeof posted === 'string' ? Buffer.from(posted, 'base64').toString('utf8') : '';
}
