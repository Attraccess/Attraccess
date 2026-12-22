import { Test } from '@nestjs/testing';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { ForbiddenException, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LicenseRefusalCode, SSOProviderType } from '@attraccess/application-models';
import { SSOSamlGuard } from './saml.guard';
import { SSOService } from '../sso.service';
import { SettingsService } from '../../../../settings/settings.service';
import { LicenseError, LicenseService, LicenseModuleType } from '../../../../license/license.service';
import { LicenseRefusedException } from '../../../../license/license-refused.exception';
import { MetricsService } from '../../../../metrics/metrics.service';
import {
  InvalidSSOProviderIdException,
  InvalidSSOProviderTypeException,
  SSOProviderNotFoundException,
} from '../errors';
import { SsoConfirmationService } from '../../identity-check/sso-confirmation.service';
import { SamlLoginCookie } from './saml-login-cookie';
import { SAML_LOGIN_LIFETIME_MS, SamlLoginState, SSOSamlRequest } from './saml.types';

describe('SAML request preparation', () => {
  const sso = { getProviderByTypeAndIdWithConfiguration: jest.fn() };
  const settings = { getUrl: jest.fn() };
  const license = { verifyLicense: jest.fn() };
  const inc = jest.fn();
  const confirmation = { begin: jest.fn() };
  let guard: SSOSamlGuard;
  const configuration = { entryPoint: 'https://idp.example/saml' };
  const loginUrl = `/api/auth/sso/${SSOProviderType.SAML}/7/login`;
  const callbackUrl = `/api/auth/sso/${SSOProviderType.SAML}/7/callback`;
  beforeEach(async () => {
    jest.resetAllMocks();
    settings.getUrl.mockResolvedValue('https://access.example');
    sso.getProviderByTypeAndIdWithConfiguration.mockResolvedValue({ samlConfiguration: configuration });
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const module = await Test.createTestingModule({
      providers: [
        SSOSamlGuard,
        SamlLoginCookie,
        { provide: ConfigService, useValue: { get: () => ({ AUTH_SESSION_SECRET: 'saml-guard-test-secret' }) } },
        { provide: SSOService, useValue: sso },
        { provide: SettingsService, useValue: settings },
        { provide: LicenseService, useValue: license },
        { provide: MetricsService, useValue: { authSsoLoginFailuresTotal: { inc } } },
        { provide: SsoConfirmationService, useValue: confirmation },
      ],
    }).compile();
    guard = module.get(SSOSamlGuard);
  });
  afterEach(() => jest.restoreAllMocks());
  const request = (url = loginUrl, extra: object = {}) => ({ url, query: {}, cookies: {}, ...extra });
  const response = () => ({ cookie: jest.fn(), clearCookie: jest.fn() });
  const context = (req: object, res: object = response()) => new ExecutionContextHost([req, res]);
  const stateOf = (req: object) => (req as SSOSamlRequest).ssoSamlOptions?.loginState as SamlLoginState;

  /** Starts a sign-in through the guard and returns the cookie value and state a browser would hold. */
  async function startLogin(url = loginUrl) {
    const req = request(url);
    const res = response();
    await guard.canActivate(context(req, res));
    const [name, value, options] = res.cookie.mock.calls[0];
    return { req, name, value: value as string, options, state: stateOf(req) };
  }
  const callback = (cookie: string | undefined, relayState: unknown, url = callbackUrl) =>
    request(url, {
      cookies: cookie === undefined ? {} : { [SamlLoginCookie.NAME]: cookie },
      body: { SAMLResponse: 'response', RelayState: relayState },
    });

  it('pins provider-specific options to this request', async () => {
    const req = request(`${loginUrl}?redirectTo=%2Fresources`);
    await expect(guard.canActivate(context(req))).resolves.toBe(true);
    expect(license.verifyLicense).toHaveBeenCalledWith({ modules: [LicenseModuleType.SSO] });
    expect(sso.getProviderByTypeAndIdWithConfiguration).toHaveBeenCalledWith(SSOProviderType.SAML, 7);
    expect(req).toMatchObject({
      ssoSamlOptions: {
        phase: 'login',
        providerId: 7,
        samlConfiguration: configuration,
        callbackUrl: `https://access.example${callbackUrl}`,
        loginState: { providerId: 7, redirectTo: 'https://access.example/resources' },
      },
    });
    expect(inc).not.toHaveBeenCalled();
  });

  it('starts a sign-in bound to this browser with an opaque RelayState handle', async () => {
    const now = Date.now();
    const { req, name, value, options, state } = await startLogin(`${loginUrl}?redirectTo=%2Fresources`);
    expect(name).toBe('__Host-saml-login');
    expect(options).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
      maxAge: SAML_LOGIN_LIFETIME_MS,
    });
    expect(value).toMatch(/^[\w-]+\.[\w-]+$/);
    expect(state.requestId).toMatch(/^_[0-9a-f]{40}$/);
    // At least 128 random bits, never the redirect address.
    expect(Buffer.from(state.relayState, 'base64url').length).toBeGreaterThanOrEqual(16);
    expect(req.query).toEqual({ RelayState: state.relayState });
    expect(state.expiresAt).toBeGreaterThanOrEqual(now + SAML_LOGIN_LIFETIME_MS);
  });

  it('uses the application URL as the default redirect target', async () => {
    const { state } = await startLogin();
    expect(state.redirectTo).toBe('https://access.example');
  });

  it('gives each sign-in its own request ID and handle', async () => {
    const first = await startLogin();
    const second = await startLogin();
    expect(second.state.requestId).not.toBe(first.state.requestId);
    expect(second.state.relayState).not.toBe(first.state.relayState);
  });

  it('accepts the callback for the sign-in this browser started, and clears the cookie', async () => {
    const { value, state } = await startLogin(`${loginUrl}?redirectTo=%2Fresources`);
    const req = callback(value, state.relayState);
    const res = response();
    await expect(guard.canActivate(context(req, res))).resolves.toBe(true);
    expect(stateOf(req)).toEqual(state);
    expect(res.clearCookie).toHaveBeenCalledWith('__Host-saml-login', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    expect(res.cookie).not.toHaveBeenCalled();
    expect(inc).not.toHaveBeenCalled();
  });

  describe('rejects a callback that does not answer this browser’s sign-in', () => {
    const tamper = (value: string) => {
      const [data, signature] = value.split('.');
      const state = JSON.parse(Buffer.from(data, 'base64url').toString()) as SamlLoginState;
      const forged = Buffer.from(JSON.stringify({ ...state, redirectTo: 'https://evil.example/' })).toString(
        'base64url',
      );
      return `${forged}.${signature}`;
    };
    /** Refused with 401, the cookie cleared, counted once, and no sign-in handed on to passport. */
    async function expectRefused(req: object) {
      const res = response();
      await expect(guard.canActivate(context(req, res))).rejects.toBeInstanceOf(UnauthorizedException);
      expect(res.clearCookie).toHaveBeenCalledWith('__Host-saml-login', expect.objectContaining({ path: '/' }));
      expect(inc).toHaveBeenCalledTimes(1);
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'invalid_assertion' });
      expect(stateOf(req)).toBeUndefined();
    }

    it.each([
      ['no cookie', () => undefined, (state: SamlLoginState) => state.relayState],
      ['an unsigned cookie', (value: string) => value.split('.')[0], (state: SamlLoginState) => state.relayState],
      ['a tampered cookie', tamper, (state: SamlLoginState) => state.relayState],
      ['a garbage cookie', () => 'garbage', (state: SamlLoginState) => state.relayState],
      ['a different RelayState', (value: string) => value, () => 'attacker-handle'],
      ['a RelayState URL', (value: string) => value, () => 'https://evil.example/'],
      ['no RelayState', (value: string) => value, () => undefined],
    ])('%s', async (_name, cookie, relayState) => {
      const started = await startLogin();
      await expectRefused(callback(cookie(started.value), relayState(started.state)));
    });

    it('an expired sign-in', async () => {
      const started = await startLogin();
      jest.spyOn(Date, 'now').mockReturnValue(started.state.expiresAt);
      await expectRefused(callback(started.value, started.state.relayState));
    });

    it('a sign-in started with another provider', async () => {
      const started = await startLogin(`/api/auth/sso/${SSOProviderType.SAML}/8/login`);
      await expectRefused(callback(started.value, started.state.relayState));
    });

    it('a cookie signed with another key', async () => {
      const other = new SamlLoginCookie({ get: () => ({ AUTH_SESSION_SECRET: 'other' }) } as unknown as ConfigService);
      const res = response();
      const state = other.start(res as never, 7, 'https://evil.example/');
      const [, value] = res.cookie.mock.calls[0];
      // Its own RelayState, so only the signature can refuse it.
      await expectRefused(callback(value, state.relayState));
    });

    it.each([
      ['a SAMLRequest in the query', `${callbackUrl}?SAMLRequest=x`, {}],
      ['a SAMLResponse in the query', `${callbackUrl}?SAMLResponse=x`, {}],
      ['a posted SAMLRequest', callbackUrl, { SAMLRequest: 'x' }],
    ])('%s besides the posted SAMLResponse', async (_name, url, extra) => {
      const started = await startLogin();
      await expectRefused(
        request(url, {
          cookies: { [SamlLoginCookie.NAME]: started.value },
          body: { SAMLResponse: 'response', RelayState: started.state.relayState, ...extra },
        }),
      );
    });

    it('no SAMLResponse, which would otherwise start a new sign-in from the callback', async () => {
      const started = await startLogin();
      await expectRefused(
        request(callbackUrl, {
          cookies: { [SamlLoginCookie.NAME]: started.value },
          body: { RelayState: started.state.relayState },
        }),
      );
    });
  });

  it('clears the cookie even when the callback is refused before the sign-in is checked', async () => {
    const started = await startLogin();
    license.verifyLicense.mockRejectedValue(new Error('expired'));
    const res = response();
    await expect(
      guard.canActivate(context(callback(started.value, started.state.relayState), res)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(res.clearCookie).toHaveBeenCalled();
  });

  it('rejects an invalid redirect target before starting a sign-in', async () => {
    const res = response();
    await expect(guard.canActivate(context(request(`${loginUrl}?redirectTo=http%3A%2F%2F%5B`), res))).rejects.toThrow(
      'Invalid redirectTo parameter',
    );
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it.each(['SAMLRequest', 'SAMLResponse'])('rejects a login start carrying a %s in its query', async (name) => {
    const res = response();
    await expect(guard.canActivate(context(request(`${loginUrl}?${name}=x`), res))).rejects.toThrow(
      'Unexpected SAML message',
    );
    expect(res.cookie).not.toHaveBeenCalled();
    expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'guard_rejected' });
  });

  it('rejects a redirect target too long to fit in the sign-in cookie', async () => {
    const res = response();
    const long = encodeURIComponent(`/resources?q=${'x'.repeat(2100)}`);
    await expect(guard.canActivate(context(request(`${loginUrl}?redirectTo=${long}`), res))).rejects.toThrow(
      'Invalid redirectTo parameter',
    );
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('answers a license refusal with its code', async () => {
    license.verifyLicense.mockRejectedValue(new LicenseError('Expired', LicenseRefusalCode.NotValid));
    const thrown = await guard.canActivate(context(request())).catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(LicenseRefusedException);
    expect((thrown as LicenseRefusedException).getResponse()).toMatchObject({ code: LicenseRefusalCode.NotValid });
    expect(JSON.stringify((thrown as LicenseRefusedException).getResponse())).not.toContain('Expired');
    expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'guard_rejected' });
  });

  it('rejects an unlicensed request before resolving provider configuration', async () => {
    license.verifyLicense.mockRejectedValue(new Error('expired'));
    await expect(guard.canActivate(context(request()))).rejects.toBeInstanceOf(ForbiddenException);
    expect(sso.getProviderByTypeAndIdWithConfiguration).not.toHaveBeenCalled();
    expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'guard_rejected' });
  });
  it('fails closed when no application URL is configured', async () => {
    settings.getUrl.mockResolvedValue(null);
    await expect(guard.canActivate(context(request()))).resolves.toBe(false);
    expect(inc).toHaveBeenCalled();
  });
  it.each([
    [`/api/auth/sso/${SSOProviderType.SAML}/invalid/login`, InvalidSSOProviderIdException],
    ['/api/auth/sso/invalid/7/login', InvalidSSOProviderTypeException],
  ])('rejects malformed routes %s', async (url, error) => {
    await expect(guard.canActivate(context(request(url)))).rejects.toBeInstanceOf(error);
    expect(inc).toHaveBeenCalledTimes(1);
  });
  it.each([null, {}])('rejects unavailable SAML configuration %p', async (provider) => {
    sso.getProviderByTypeAndIdWithConfiguration.mockResolvedValue(provider);
    await expect(guard.canActivate(context(request()))).rejects.toBeInstanceOf(SSOProviderNotFoundException);
  });
});
