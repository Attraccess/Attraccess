import { ExecutionContext, ForbiddenException, Logger } from '@nestjs/common';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { LicenseRefusedException } from '../../../../license/license-refused.exception';
import { SSOOIDCGuard } from './oidc.guard';
import { SSOOIDCStrategy, SSO_OIDC_CALLBACK_URL_REQUEST_KEY, SSO_OIDC_STATE_REQUEST_KEY } from './oidc.strategy';
import { SettingsService } from '../../../../settings/settings.service';
import { SSOService } from '../sso.service';
import { LicenseError, LicenseService } from '../../../../license/license.service';
import { pendingSsoIdentityCheck } from '../../identity-check/sso-identity-check-request';
import { OidcCookieStateStore } from './oidc-cookie-state-store';
import { ModuleRef } from '@nestjs/core';
import type { SsoProviderRecord } from '@attraccess/application-models';
import { MetricsService } from '../../../../metrics/metrics.service';

// Mock the strategy module so `new SSOOIDCStrategy(...)` doesn't invoke
// the real passport constructor but lets us assert it was called correctly.
jest.mock('./oidc.strategy', () => {
  const actual = jest.requireActual('./oidc.strategy');
  return {
    ...actual,
    SSOOIDCStrategy: jest.fn(),
  };
});

describe('SSOOIDCGuard', () => {
  let guard: SSOOIDCGuard;
  let settingsService: jest.Mocked<Pick<SettingsService, 'getUrl'>>;
  let ssoService: jest.Mocked<Pick<SSOService, 'getProviderByTypeAndIdWithConfiguration'>>;
  let licenseService: jest.Mocked<Pick<LicenseService, 'verifyLicense'>>;
  let mockModuleRef: ModuleRef;
  let mockStateStore: OidcCookieStateStore;
  let metricsService: jest.Mocked<Pick<MetricsService, 'authSsoLoginFailuresTotal'>>;

  const mockOidcProvider = {
    id: 1,
    type: 'oidc' as const,
    oidcConfiguration: {
      id: 1,
      ssoProviderId: 1,
      issuer: 'https://issuer.example',
      authorizationURL: 'https://issuer.example/auth',
      tokenURL: 'https://issuer.example/token',
      userInfoURL: 'https://issuer.example/userinfo',
      clientId: 'client',
      clientSecret: 'secret',
      scopes: null,
      usernameClaimPaths: null,
      emailClaimPaths: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ssoProvider: null,
    },
  };

  function createContext(req: Record<string, unknown>): ExecutionContext {
    return {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}) }),
    } as unknown as ExecutionContext;
  }

  const confirmation = { begin: jest.fn() };
  const takeIdentityCheck = jest.fn();

  beforeEach(async () => {
    confirmation.begin.mockReset();
    (SSOOIDCStrategy as jest.Mock).mockClear();

    settingsService = {
      getUrl: jest.fn().mockResolvedValue('https://api.example.com'),
    };
    ssoService = {
      getProviderByTypeAndIdWithConfiguration: jest.fn().mockResolvedValue(mockOidcProvider),
    };
    licenseService = {
      verifyLicense: jest.fn().mockResolvedValue({ valid: true }),
    };

    mockModuleRef = {} as ModuleRef;
    takeIdentityCheck.mockReset().mockReturnValue(null);
    mockStateStore = { takeIdentityCheck } as unknown as OidcCookieStateStore;
    metricsService = {
      authSsoLoginFailuresTotal: { inc: jest.fn() } as never,
    };

    guard = new SSOOIDCGuard(
      ssoService as unknown as SSOService,
      mockModuleRef,
      settingsService as unknown as SettingsService,
      licenseService as unknown as LicenseService,
      mockStateStore,
      metricsService as unknown as MetricsService,
      confirmation as never,
    );
  });

  describe('license', () => {
    beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
    afterEach(() => jest.restoreAllMocks());

    it('answers a license refusal with its code and records the failure', async () => {
      licenseService.verifyLicense.mockRejectedValue(
        new LicenseError('LICENSE_KEY_NOT_CONFIGURED', LicenseRefusalCode.KeyNotConfigured),
      );
      const thrown = await guard.canActivate(createContext({ url: '/api/auth/sso/OIDC/1/login' })).catch((e) => e);
      expect(thrown).toBeInstanceOf(LicenseRefusedException);
      expect(thrown.getResponse()).toMatchObject({ code: LicenseRefusalCode.KeyNotConfigured });
      expect(metricsService.authSsoLoginFailuresTotal.inc).toHaveBeenCalled();
      expect(ssoService.getProviderByTypeAndIdWithConfiguration).not.toHaveBeenCalled();
    });

    it('keeps the plain 403 for a failure that is not a license refusal', async () => {
      licenseService.verifyLicense.mockRejectedValue(new Error('down'));
      const thrown = await guard.canActivate(createContext({ url: '/api/auth/sso/OIDC/1/login' })).catch((e) => e);
      expect(thrown).toBeInstanceOf(ForbiddenException);
      expect(thrown).not.toBeInstanceOf(LicenseRefusedException);
    });
  });

  it('sets per-request callback URL (fixed, no query) and state with redirectTo on request', async () => {
    const req: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/1/login?redirectTo=/dashboard',
    };
    const context = createContext(req);

    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(req[SSO_OIDC_CALLBACK_URL_REQUEST_KEY]).toBe('https://api.example.com/api/auth/sso/OIDC/1/callback');
    expect(req[SSO_OIDC_STATE_REQUEST_KEY]).toEqual({ redirectTo: '/dashboard' });
  });

  it('builds fixed callback URL from URL setting and provider id, passes redirectTo in state', async () => {
    settingsService.getUrl.mockResolvedValue('https://backend.mycompany.com');
    const req: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/42/login?redirectTo=/home',
    };
    const context = createContext(req);

    await guard.canActivate(context);

    expect(req[SSO_OIDC_CALLBACK_URL_REQUEST_KEY]).toBe('https://backend.mycompany.com/api/auth/sso/OIDC/42/callback');
    expect(req[SSO_OIDC_STATE_REQUEST_KEY]).toEqual({ redirectTo: '/home' });
  });

  it('allows callback route without redirectTo (redirectTo comes from state)', async () => {
    const req: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/1/callback?code=abc&state=xyz',
    };
    const context = createContext(req);

    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(req[SSO_OIDC_CALLBACK_URL_REQUEST_KEY]).toBe('https://api.example.com/api/auth/sso/OIDC/1/callback');
    expect(req[SSO_OIDC_STATE_REQUEST_KEY]).toBeUndefined();
  });

  it('records OIDC guard rejections as SSO login failures', async () => {
    const req: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/not-a-number/login?redirectTo=/dashboard',
    };

    await expect(guard.canActivate(createContext(req))).rejects.toThrow();

    expect(metricsService.authSsoLoginFailuresTotal.inc).toHaveBeenCalledWith({
      provider_type: 'oidc',
      reason: 'guard_rejected',
    });
  });

  // ─── Regression guards: strategy must be created per request with real config ──

  it('creates a new SSOOIDCStrategy per request with the real provider config from the database', async () => {
    const req: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/1/login?redirectTo=/dashboard',
    };

    await guard.canActivate(createContext(req));

    expect(SSOOIDCStrategy).toHaveBeenCalledTimes(1);
    expect(SSOOIDCStrategy).toHaveBeenCalledWith(
      mockModuleRef,
      mockOidcProvider.oidcConfiguration,
      expect.stringContaining('/api/auth/sso/OIDC/1/callback'),
      mockStateStore,
    );
  });

  it('passes the exact OidcCookieStateStore instance to the strategy', async () => {
    const req: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/1/login?redirectTo=/dashboard',
    };

    await guard.canActivate(createContext(req));

    const stateStoreArg = (SSOOIDCStrategy as jest.Mock).mock.calls[0][3];
    expect(stateStoreArg).toBe(mockStateStore);
  });

  it('creates strategy with the correct provider config when different providers are used', async () => {
    const provider42Config = {
      ...mockOidcProvider.oidcConfiguration,
      id: 42,
      ssoProviderId: 42,
      issuer: 'https://other-issuer.example',
      authorizationURL: 'https://other-issuer.example/auth',
      tokenURL: 'https://other-issuer.example/token',
      userInfoURL: 'https://other-issuer.example/userinfo',
      clientId: 'other-client',
      clientSecret: 'other-secret',
    };
    ssoService.getProviderByTypeAndIdWithConfiguration.mockResolvedValue({
      ...mockOidcProvider,
      id: 42,
      oidcConfiguration: provider42Config,
    } as unknown as SsoProviderRecord);

    const req: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/42/login?redirectTo=/home',
    };

    await guard.canActivate(createContext(req));

    expect(SSOOIDCStrategy).toHaveBeenCalledWith(
      mockModuleRef,
      provider42Config,
      expect.stringContaining('/api/auth/sso/OIDC/42/callback'),
      mockStateStore,
    );
  });

  it('creates a fresh strategy on each request (not reusing a stale instance)', async () => {
    const req1: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/1/login?redirectTo=/a',
    };
    const req2: Record<string, unknown> = {
      url: '/api/auth/sso/OIDC/1/login?redirectTo=/b',
    };

    await guard.canActivate(createContext(req1));
    await guard.canActivate(createContext(req2));

    expect(SSOOIDCStrategy).toHaveBeenCalledTimes(2);
  });

  describe('identity checks', () => {
    const url = '/api/auth/sso/OIDC/1/login?redirectTo=/account&purpose=identity-check';

    it('binds the state to the signed-in user and session', async () => {
      confirmation.begin.mockResolvedValue({ userId: 7, sessionId: 'session-1' });
      const req: Record<string, unknown> = { url };

      await guard.canActivate(createContext(req));

      expect(confirmation.begin).toHaveBeenCalledWith(req, 'OIDC', 1);
      expect(req[SSO_OIDC_STATE_REQUEST_KEY]).toEqual({
        redirectTo: '/account',
        identityCheck: { userId: 7, sessionId: 'session-1' },
      });
    });

    it('sets up the process-wide strategy last, so another request cannot replace its provider meanwhile', async () => {
      confirmation.begin.mockImplementation(async () => {
        await Promise.resolve();
        expect(SSOOIDCStrategy).not.toHaveBeenCalled();
        return { userId: 7, sessionId: 'session-1' };
      });
      await guard.canActivate(createContext({ url }));
      expect(confirmation.begin).toHaveBeenCalled();
      expect(SSOOIDCStrategy).toHaveBeenCalledTimes(1);
    });

    it('does not start when nobody is signed in', async () => {
      confirmation.begin.mockRejectedValue(new ForbiddenException('SsoConfirmationNotSignedIn'));
      const req: Record<string, unknown> = { url };
      await expect(guard.canActivate(createContext(req))).rejects.toThrow('SsoConfirmationNotSignedIn');
      expect(req[SSO_OIDC_STATE_REQUEST_KEY]).toBeUndefined();
    });

    it('marks a callback only from the verified state', async () => {
      const check = { userId: 7, sessionId: 'session-1', redirectTo: '/account' };
      takeIdentityCheck.mockReturnValueOnce(check).mockReturnValueOnce(null);
      const answered = { url: '/api/auth/sso/OIDC/1/callback?state=a' };
      await guard.canActivate(createContext(answered));
      expect(pendingSsoIdentityCheck(answered)).toEqual(check);

      const signIn = { url: '/api/auth/sso/OIDC/1/callback?state=a&purpose=identity-check' };
      await guard.canActivate(createContext(signIn));
      expect(pendingSsoIdentityCheck(signIn)).toBeUndefined();
    });
  });
});
