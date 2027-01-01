import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  INestApplication,
  Injectable,
  Logger,
  Post,
  UnauthorizedException,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EXCEPTION_FILTERS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { MetricsService } from '../../../metrics/metrics.service';
import { SettingsService } from '../../../settings/settings.service';
import { UserDisabledException } from '../errors/userDisabled.exception';
import { SsoConfirmationService } from '../identity-check/sso-confirmation.service';
import { SsoIdentityCheckFailedException } from '../identity-check/sso-identity-check.exception-filter';
import { LicenseRefusedException } from '../../../license/license-refused.exception';
import {
  InvalidSSOProviderIdException,
  InvalidSSOProviderTypeException,
  SsoNotLicensedException,
  SSOProviderNotFoundException,
} from './errors';
import { SSOLinkTokenService } from './link-token.service';
import { AccountLinkingRequiredException } from './oidc/exceptions/account-linking-required.exception';
import { OidcCookieStateStore } from './oidc/oidc-cookie-state-store';
import { SamlLoginCookie } from './saml/saml-login-cookie';
import { SamlResponseRejectedException } from './saml/saml-response-check';
import { SSOController } from './sso.controller';

const APP = 'https://app.example.test';
const DEEP_LINK = `${APP}/resources/7?tab=usage&ssoError=SsoSignInFailed`;

let thrown: unknown;
/** What passport leaves on the request when a strategy refuses without an error. */
let authInfo: unknown;

@Injectable()
class ThrowingGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().authInfo = authInfo;
    throw thrown;
  }
}

/** The filters the real route declares, in its order: which of them wins is what these tests are about. */
const filtersOf = (route: keyof SSOController) =>
  UseFilters(...(Reflect.getMetadata(EXCEPTION_FILTERS_METADATA, SSOController.prototype[route] as object) as []));

@Controller('auth/sso')
@UseGuards(ThrowingGuard)
class Routes {
  @Get('OIDC/1/login')
  @filtersOf('loginWithOidc')
  oidcLogin() {
    return null;
  }

  @Get('OIDC/1/callback')
  @filtersOf('oidcLoginCallback')
  oidcCallback() {
    return null;
  }

  @Get('SAML/1/login')
  @filtersOf('loginWithSaml')
  samlLogin() {
    return null;
  }

  @Post('SAML/1/callback')
  @filtersOf('samlLoginCallback')
  samlCallback() {
    return null;
  }
}

describe('SsoSignInFailureFilter', () => {
  let app: INestApplication;
  let applicationUrl: string | null;
  const config = { get: () => ({ MAIN_SECRET: 'filter-spec-secret' }) } as unknown as ConfigService;
  const settings = { getUrl: async () => applicationUrl } as unknown as SettingsService;
  const stateStore = new OidcCookieStateStore(settings, config);
  const loginCookie = new SamlLoginCookie(config);
  const confirmation = { fail: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [Routes],
      providers: [
        ThrowingGuard,
        { provide: OidcCookieStateStore, useValue: stateStore },
        { provide: SamlLoginCookie, useValue: loginCookie },
        { provide: SettingsService, useValue: settings },
        { provide: ApprovedOriginsService, useValue: { isApproved: async (origin: string) => origin === APP } },
        { provide: SsoConfirmationService, useValue: confirmation },
        { provide: SSOLinkTokenService, useValue: { issue: async () => 'link-token' } },
        { provide: MetricsService, useValue: { authSsoLoginFailuresTotal: { inc: jest.fn() } } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    await app.init();
  });
  afterAll(() => app.close());

  beforeEach(() => {
    applicationUrl = `${APP}/`;
    thrown = new UnauthorizedException();
    authInfo = undefined;
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  /** The signed cookie the OIDC state store sets when a sign-in starts. */
  async function stateCookie(appState: object): Promise<{ cookie: string; state: string }> {
    let value = '';
    const state = await new Promise<string>((resolve, reject) => {
      stateStore.store(
        { res: { cookie: (_name: string, signed: string) => (value = signed) } } as never,
        {},
        appState,
        {},
        (error, handle) => (error ? reject(error) : resolve(handle)),
      );
    });
    return { cookie: `oidc-state=${value}`, state };
  }

  function samlCookie(redirectTo: string, identityCheck?: { userId: number; sessionId: string }): string {
    let value = '';
    const response = { cookie: (_name: string, signed: string) => (value = signed) } as never;
    loginCookie.start(response, 1, redirectTo, identityCheck);
    return `${SamlLoginCookie.NAME}=${value}`;
  }

  const server = () => request(app.getHttpServer());
  const login = (redirectTo: string) => server().get('/auth/sso/OIDC/1/login').query({ redirectTo });

  it('returns a cancelled OIDC sign-in to the remembered page and clears the state cookie', async () => {
    const { cookie, state } = await stateCookie({ redirectTo: DEEP_LINK });

    const response = await server()
      .get('/auth/sso/OIDC/1/callback')
      .query({ state, error: 'access_denied', error_description: 'secret provider text' })
      .set('Cookie', cookie)
      .expect(302);

    expect(response.headers.location).toBe(`${APP}/resources/7?tab=usage&ssoError=SsoSignInCancelled`);
    expect(String(response.headers['set-cookie'])).toContain('oidc-state=;');
  });

  it('ignores the state cookie of another sign-in', async () => {
    const { cookie } = await stateCookie({ redirectTo: DEEP_LINK });

    const response = await server()
      .get('/auth/sso/OIDC/1/callback')
      .query({ state: 'someone-else', error: 'server_error' })
      .set('Cookie', cookie)
      .expect(302);

    expect(response.headers.location).toBe(`${APP}/?ssoError=SsoSignInFailed`);
  });

  it.each([
    ['a deleted provider', new SSOProviderNotFoundException(), 'SsoSignInUnavailable'],
    ['an invalid provider id', new InvalidSSOProviderIdException(), 'SsoSignInUnavailable'],
    ['an invalid provider type', new InvalidSSOProviderTypeException(), 'SsoSignInUnavailable'],
    ['an unlicensed instance', new SsoNotLicensedException(), 'SsoSignInUnavailable'],
    [
      'a license without SSO',
      new LicenseRefusedException({ code: 'LICENSE_MODULE_MISSING', modules: ['sso'] } as never),
      'SsoSignInUnavailable',
    ],
    ['a server fault', new Error('token endpoint down'), 'SsoSignInFailed'],
  ])('answers %s on the login route with a redirect', async (_name, error, code) => {
    thrown = error;

    const response = await login(`${APP}/projects`).expect(302);

    expect(response.headers.location).toBe(`${APP}/projects?ssoError=${code}`);
  });

  it('answers the SAML login route with a redirect too', async () => {
    thrown = new SSOProviderNotFoundException();

    const response = await server()
      .get('/auth/sso/SAML/1/login')
      .query({ redirectTo: `${APP}/projects` })
      .expect(302);

    expect(response.headers.location).toBe(`${APP}/projects?ssoError=SsoSignInUnavailable`);
  });

  it('logs why passport refused an ID token', async () => {
    authInfo = { message: 'ID token has expired.' };
    const logged = jest.spyOn(Logger.prototype, 'warn');

    await server().get('/auth/sso/OIDC/1/callback').expect(302);

    expect(logged).toHaveBeenCalledWith(expect.stringContaining('ID token has expired.'));
  });

  it('logs a server fault as an error, with its stack', async () => {
    thrown = new Error('token endpoint down');
    const logged = jest.spyOn(Logger.prototype, 'error');

    await login(`${APP}/`).expect(302);

    expect(logged).toHaveBeenCalledWith(expect.stringContaining('token endpoint down'), expect.stringContaining('at '));
  });

  it('keeps a text from outside on one log line, also in the message and the stack', async () => {
    thrown = new Error('first\r\nFORGED LOG LINE\u2028third');
    const logged = jest.spyOn(Logger.prototype, 'error').mockClear();

    await login(`${APP}/`).expect(302);

    const [message, stack] = logged.mock.calls[0] as [string, string];
    expect(message).toContain('Error: first FORGED LOG LINE third.');
    expect(message).not.toMatch(/[\r\n\u2028]/);
    expect(stack.split('\n')[0]).toBe('Error: first FORGED LOG LINE third');
  });

  it('never follows an unapproved redirectTo', async () => {
    const response = await login('https://evil.example.test/x').expect(302);

    expect(response.headers.location).toBe(`${APP}/?ssoError=SsoSignInFailed`);
  });

  it.each([
    ['RequestDenied', 'SsoSignInCancelled'],
    ['AuthnFailed', 'SsoSignInCancelled'],
    ['InvalidNameIDPolicy', 'SsoSignInFailed'],
  ])('tells a SAML answer with status %s apart', async (status, code) => {
    thrown = new SamlResponseRejectedException();
    const xml =
      '<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Responder">' +
      `<samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:${status}"/></samlp:StatusCode></samlp:Status>`;

    const response = await server()
      .post('/auth/sso/SAML/1/callback')
      .type('form')
      .send({ SAMLResponse: Buffer.from(xml).toString('base64') })
      .set('Cookie', samlCookie(DEEP_LINK))
      .expect(302);

    expect(response.headers.location).toBe(`${APP}/resources/7?tab=usage&ssoError=${code}`);
    expect(String(response.headers['set-cookie'])).toContain(`${SamlLoginCookie.NAME}=;`);
  });

  it('looks through a large hostile SAML answer at once', async () => {
    thrown = new SamlResponseRejectedException();
    const SAMLResponse = Buffer.from('StatusCode'.repeat(7_000)).toString('base64');
    const started = performance.now();

    await server().post('/auth/sso/SAML/1/callback').type('form').send({ SAMLResponse }).expect(302);

    // A search that starts over at each `StatusCode` takes more than a second here and blocks the whole server.
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('returns a SAML callback without a sign-in cookie to the application', async () => {
    const response = await server().post('/auth/sso/SAML/1/callback').expect(302);

    expect(response.headers.location).toBe(`${APP}/?ssoError=SsoSignInFailed`);
  });

  const linkingRequired = (providerType: 'OIDC' | 'SAML') =>
    new AccountLinkingRequiredException({
      email: 'a@example.test',
      externalId: 'subject',
      providerId: 1,
      providerType: providerType as never,
    });

  it('leaves account linking to its own filter', async () => {
    thrown = linkingRequired('OIDC');
    const { cookie, state } = await stateCookie({ redirectTo: `${APP}/` });

    const response = await server()
      .get('/auth/sso/OIDC/1/callback')
      .query({ state, redirectTo: `${APP}/` })
      .set('Cookie', cookie);

    expect(response.headers.location).toContain('accountLinking=required');
    expect(response.headers.location).not.toContain('ssoError');
  });

  it('leaves SAML account linking and identity checks to their own filters', async () => {
    const callback = () => server().post('/auth/sso/SAML/1/callback');

    thrown = linkingRequired('SAML');
    const linking = await callback().set('Cookie', samlCookie(`${APP}/`));
    expect(linking.headers.location).toContain('accountLinking=required');
    expect(linking.headers.location).not.toContain('ssoError');

    thrown = new SsoIdentityCheckFailedException({ userId: 1, sessionId: 's' });
    confirmation.fail.mockImplementation(async (_check, _req, res) => res.redirect(`${APP}/account`));
    expect((await callback().expect(302)).headers.location).toBe(`${APP}/account`);

    thrown = new SSOProviderNotFoundException();
    await callback()
      .set('Cookie', samlCookie(`${APP}/account`, { userId: 1, sessionId: 's' }))
      .expect(404);
  });

  it('leaves a failed identity check to its own filter', async () => {
    thrown = new SsoIdentityCheckFailedException({ userId: 1, sessionId: 's' });
    confirmation.fail.mockImplementation(async (_check, _req, res) => res.redirect(`${APP}/account`));

    const response = await server().get('/auth/sso/OIDC/1/callback').expect(302);

    expect(response.headers.location).toBe(`${APP}/account`);
  });

  it('keeps the answer to a refused identity check, also before the strategy ran', async () => {
    thrown = new SSOProviderNotFoundException();
    const { cookie, state } = await stateCookie({ identityCheck: { userId: 1, sessionId: 's' } });

    await server().get('/auth/sso/OIDC/1/callback').query({ state }).set('Cookie', cookie).expect(404);
    await server().get('/auth/sso/OIDC/1/login').query({ purpose: 'identity-check' }).expect(404);
  });

  it('keeps the refusal of a disabled account', async () => {
    thrown = new UserDisabledException();

    const response = await login(`${APP}/`).expect(403);

    expect(response.body.message).toBe('UserDisabledException');
  });

  it('keeps the JSON answer without an application URL', async () => {
    applicationUrl = null;

    const response = await server().get('/auth/sso/OIDC/1/callback').expect(401);

    expect(response.body).toEqual({ message: 'Unauthorized', statusCode: 401 });
  });
});
