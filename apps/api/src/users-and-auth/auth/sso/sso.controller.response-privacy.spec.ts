import type { Response } from 'express';
import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { MetricsService } from '../../../metrics/metrics.service';
import { SettingsService } from '../../../settings/settings.service';
import { expectNoPrivateAccountFields, privateAccount } from '../private-account.test-fixture';
import { registerSsoControllerFixture } from './sso.controller.sso-controller.test-fixture';
import { SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY } from './oidc/oidc-cookie-state-store';

describe('SSO login responses', () => {
  const fixture = registerSsoControllerFixture();

  function request(): AuthenticatedRequest {
    return {
      user: privateAccount(),
      headers: { 'user-agent': 'curl/8', accept: 'application/json' },
      ip: '127.0.0.1',
      connection: { remoteAddress: '127.0.0.1' },
    } as unknown as AuthenticatedRequest;
  }

  const response = () => ({ cookie: jest.fn(), redirect: jest.fn() }) as unknown as Response;

  it('an OIDC callback without a redirect target returns only the public profile', async () => {
    const result = await fixture.controller.oidcLoginCallback(request(), undefined, response());

    expect(result).toMatchObject({ authToken: 'mock-session-token' });
    expectNoPrivateAccountFields(result);
    expect(fixture.module.get(MetricsService).authSsoLoginTotal.inc).toHaveBeenCalledWith({ provider_type: 'oidc' });
  });

  it('a SAML callback with no redirect target and no app URL returns only the public profile', async () => {
    jest.mocked(fixture.module.get(SettingsService).getUrl).mockResolvedValue('');

    const result = await fixture.controller.samlLoginCallback(request(), response(), '2');

    expect(result).toMatchObject({ authToken: 'mock-session-token' });
    expectNoPrivateAccountFields(result);
    expect(fixture.module.get(MetricsService).authSsoLoginTotal.inc).toHaveBeenCalledWith({ provider_type: 'saml' });
  });

  it('sends a SAML sign-in only to the address in its verified sign-in cookie, never a posted or query one', async () => {
    const res = response();
    const req = Object.assign(request(), {
      query: { redirectTo: 'https://evil.example/q', RelayState: 'https://evil.example/r' },
      body: { RelayState: 'https://evil.example/b' },
      ssoSamlOptions: { loginState: { redirectTo: 'https://app.example/resources?ssoLinkToken=old' } },
    });

    await fixture.controller.samlLoginCallback(req, res, '2');

    expect(res.redirect).toHaveBeenCalledWith('https://app.example/resources');
  });

  it.each([
    ['OIDC', 'state'],
    ['SAML', 'sign-in cookie'],
  ])('never sends a successful %s sign-in to an unapproved address from its %s', async (type) => {
    jest.mocked(fixture.module.get(SettingsService).getUrl).mockResolvedValue('https://app.example');
    const res = response();
    if (type === 'OIDC') {
      const req = Object.assign(request(), { [SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY]: 'https://evil.example/x' });
      await fixture.controller.oidcLoginCallback(req, 'https://evil.example/q', res);
    } else {
      const req = Object.assign(request(), {
        ssoSamlOptions: { loginState: { redirectTo: 'https://evil.example/x' } },
      });
      await fixture.controller.samlLoginCallback(req, res, '2');
    }

    expect(res.redirect).toHaveBeenCalledWith('https://app.example/');
  });
});
