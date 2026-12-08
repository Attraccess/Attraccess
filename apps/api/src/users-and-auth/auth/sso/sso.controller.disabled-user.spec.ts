import type { Response } from 'express';
import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { MetricsService } from '../../../metrics/metrics.service';
import { SettingsService } from '../../../settings/settings.service';
import { SessionService } from '../session.service';
import { SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY } from './oidc/oidc-cookie-state-store';
import { registerSsoControllerFixture } from './sso.controller.sso-controller.test-fixture';

// ATT-1549: an SSO sign-in that resolves to a disabled account ends without a session.
describe('SSO sign-in of a disabled user', () => {
  const fixture = registerSsoControllerFixture();

  function request(extra: Record<string, unknown> = {}): AuthenticatedRequest {
    return {
      user: { id: 9, username: 'gone', email: 'gone@example.com', isDisabled: true },
      headers: { 'user-agent': 'Mozilla/5.0' },
      ip: '127.0.0.1',
      connection: { remoteAddress: '127.0.0.1' },
      query: {},
      ...extra,
    } as unknown as AuthenticatedRequest;
  }

  const response = () => ({ cookie: jest.fn(), redirect: jest.fn() }) as unknown as Response & { redirect: jest.Mock };

  function expectRefusal(providerType: 'oidc' | 'saml', providerId?: number) {
    expect(fixture.module.get(SessionService).createSession).not.toHaveBeenCalled();
    expect(fixture.cookieConfigService.setAuthCookie).not.toHaveBeenCalled();
    // A refused sign-in is a failure only, never also a successful login.
    expect(fixture.module.get(MetricsService).authSsoLoginTotal.inc).not.toHaveBeenCalled();
    expect(fixture.module.get(MetricsService).authSsoLoginFailuresTotal.inc).toHaveBeenCalledWith({
      provider_type: providerType,
      reason: 'user_disabled',
    });
    expect(fixture.identityAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'identity.sso_login',
        outcome: 'failed',
        subject: expect.objectContaining({ id: 9 }),
        details: { ...(providerId ? { providerId } : {}), reason: 'account_disabled' },
      }),
    );
  }

  it('OIDC: redirects to the target from the state cookie with only ssoError added', async () => {
    const res = response();
    const req = request({
      [SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY]:
        'https://app.example/login?accountLinking=required&ssoLinkToken=x&email=a',
    });

    await fixture.controller.oidcLoginCallback(req, 'https://evil.example/q', res, '1');

    expect(res.redirect).toHaveBeenCalledWith('https://app.example/login?ssoError=UserDisabledException');
    expectRefusal('oidc', 1);
  });

  it('OIDC: never sends the refusal to an unapproved address, but to the application URL', async () => {
    jest.mocked(fixture.module.get(SettingsService).getUrl).mockResolvedValue('https://app.example');
    const res = response();
    const req = request({ [SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY]: 'https://evil.example/x' });

    await fixture.controller.oidcLoginCallback(req, undefined, res, '1');

    expect(res.redirect).toHaveBeenCalledWith('https://app.example/?ssoError=UserDisabledException');
    expectRefusal('oidc', 1);
  });

  it('OIDC: answers 403 UserDisabledException without a redirect target', async () => {
    await expect(fixture.controller.oidcLoginCallback(request(), undefined, response(), '1')).rejects.toMatchObject({
      status: 403,
      message: 'UserDisabledException',
    });
    expectRefusal('oidc', 1);
  });

  it('SAML: redirects to the address of the verified sign-in cookie, never a posted one', async () => {
    const res = response();
    const req = request({
      body: { RelayState: 'https://evil.example/b' },
      ssoSamlOptions: { loginState: { redirectTo: 'https://app.example/resources' } },
    });

    await fixture.controller.samlLoginCallback(req, res, '2');

    expect(res.redirect).toHaveBeenCalledWith('https://app.example/resources?ssoError=UserDisabledException');
    expectRefusal('saml', 2);
  });

  it('SAML: falls back to the application URL, and to 403 without one', async () => {
    const settings = jest.mocked(fixture.module.get(SettingsService).getUrl);
    settings.mockResolvedValue('https://app.example');
    const res = response();

    await fixture.controller.samlLoginCallback(request(), res, '2');
    expect(res.redirect).toHaveBeenCalledWith('https://app.example/?ssoError=UserDisabledException');

    settings.mockResolvedValue('');
    await expect(fixture.controller.samlLoginCallback(request(), response(), '2')).rejects.toMatchObject({
      status: 403,
    });
    expectRefusal('saml', 2);
  });

  it('answers 403 instead of a server error when the configured application URL is malformed', async () => {
    jest.mocked(fixture.module.get(SettingsService).getUrl).mockResolvedValue('not a url');
    const res = response();

    await expect(fixture.controller.samlLoginCallback(request(), res, '2')).rejects.toMatchObject({
      status: 403,
      message: 'UserDisabledException',
    });
    expect(res.redirect).not.toHaveBeenCalled();
    expectRefusal('saml', 2);
  });
});
