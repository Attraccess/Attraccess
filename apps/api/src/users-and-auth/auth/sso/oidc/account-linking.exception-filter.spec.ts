import { ArgumentsHost } from '@nestjs/common';
import { SSOProviderType } from '@attraccess/application-models';
import { AccountLinkingExceptionFilter } from './account-linking.exception-filter';
import { AccountLinkingRequiredException } from './exceptions/account-linking-required.exception';
import { SSOLinkTokenService } from '../link-token.service';
import { MetricsService } from '../../../../metrics/metrics.service';
import { SettingsService } from '../../../../settings/settings.service';
import { ApprovedOriginsService } from '../../../../common/security/approved-origins.service';

describe('AccountLinkingExceptionFilter', () => {
  const exception = (providerType: SSOProviderType) =>
    new AccountLinkingRequiredException({
      email: 'user@example.com',
      externalId: 'name-id',
      providerId: 2,
      providerType,
    });

  function setup(request: Record<string, unknown>, approved: string[] = ['https://app.example']) {
    const settings = { getUrl: jest.fn().mockResolvedValue('https://app.example/home') };
    const response = { redirect: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() };
    const host = {
      switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ query: {}, ...request }) }),
    } as unknown as ArgumentsHost;
    const linkTokens = { issue: jest.fn().mockResolvedValue('signed-token') };
    const filter = new AccountLinkingExceptionFilter(
      linkTokens as unknown as SSOLinkTokenService,
      { authSsoLoginFailuresTotal: { inc: jest.fn() } } as unknown as MetricsService,
      { isApproved: jest.fn(async (origin: string) => approved.includes(origin)) } as unknown as ApprovedOriginsService,
      settings as unknown as SettingsService,
    );
    return { filter, host, response, linkTokens };
  }

  const signIn = (redirectTo: string) => ({ ssoSamlOptions: { loginState: { redirectTo } } });

  it('redirects a SAML callback to the approved address of its verified sign-in with the link token', async () => {
    const { filter, host, response, linkTokens } = setup(signIn('https://app.example/?foo=bar'));
    await filter.catch(exception(SSOProviderType.SAML), host);
    expect(linkTokens.issue).toHaveBeenCalledWith({
      email: 'user@example.com',
      providerId: 2,
      providerType: SSOProviderType.SAML,
      ssoSubject: 'name-id',
    });
    const target = new URL(response.redirect.mock.calls[0][0]);
    expect(target.origin).toBe('https://app.example');
    expect(target.searchParams.get('accountLinking')).toBe('required');
    expect(target.searchParams.get('ssoLinkToken')).toBe('signed-token');
    expect(target.searchParams.get('foo')).toBe('bar');
  });

  it('keeps the query of the page opened before, replacing what an earlier attempt added', async () => {
    const page =
      'https://app.example/resources?qa=1&x=2&ssoError=SsoSignInFailed&ssoLinkToken=old&email=old@example.com';
    const { filter, host, response } = setup({ query: { redirectTo: page } });
    await filter.catch(exception(SSOProviderType.OIDC), host);
    const target = new URL(response.redirect.mock.calls[0][0]);
    expect(target.pathname).toBe('/resources');
    expect([...target.searchParams]).toEqual([
      ['qa', '1'],
      ['x', '2'],
      ['accountLinking', 'required'],
      ['ssoLinkToken', 'signed-token'],
      ['email', 'user@example.com'],
    ]);
  });

  it('sends a SAML callback without a verified sign-in to the configured application URL', async () => {
    const { filter, host, response } = setup({ body: { SAMLResponse: 'x' } });
    await filter.catch(exception(SSOProviderType.SAML), host);
    const target = new URL(response.redirect.mock.calls[0][0]);
    expect(target.origin + target.pathname).toBe('https://app.example/home');
    expect(target.searchParams.get('accountLinking')).toBe('required');
  });

  it.each(['https://evil.example/', 'not a url'])(
    'never redirects to the unapproved or malformed sign-in address %p',
    async (redirectTo) => {
      const { filter, host, response } = setup(signIn(redirectTo));
      await filter.catch(exception(SSOProviderType.SAML), host);
      expect(new URL(response.redirect.mock.calls[0][0]).origin).toBe('https://app.example');
    },
  );

  it('ignores a posted RelayState and redirectTo query, even approved ones', async () => {
    const { filter, host, response } = setup({
      query: { redirectTo: 'https://app.example/query', RelayState: 'https://app.example/relay-query' },
      body: { RelayState: 'https://app.example/relay' },
      ...signIn('https://app.example/from-cookie'),
    });
    await filter.catch(exception(SSOProviderType.SAML), host);
    expect(response.redirect.mock.calls[0][0]).toMatch(/^https:\/\/app\.example\/from-cookie\?/);
    const posted = setup({ body: { RelayState: 'https://app.example/relay' } });
    await posted.filter.catch(exception(SSOProviderType.SAML), posted.host);
    expect(new URL(posted.response.redirect.mock.calls[0][0]).pathname).toBe('/home');
  });

  it('ignores RelayState for OIDC and answers with JSON when there is no redirect target', async () => {
    const oidc = setup({ body: { RelayState: 'https://app.example/' } });
    await oidc.filter.catch(exception(SSOProviderType.OIDC), oidc.host);
    expect(oidc.response.redirect).not.toHaveBeenCalled();
    expect(oidc.response.status).toHaveBeenCalledWith(400);
    expect(oidc.response.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'AccountLinkingRequired' }));
  });

  it('keeps redirecting to the redirectTo query when present', async () => {
    const { filter, host, response } = setup({ query: { redirectTo: 'https://app.example/' } });
    await filter.catch(exception(SSOProviderType.OIDC), host);
    expect(response.redirect).toHaveBeenCalledTimes(1);
  });

  it('never sends the OIDC link token to an unapproved address, but to the application URL', async () => {
    const { filter, host, response } = setup({ query: { redirectTo: 'https://evil.example/q' } });
    await filter.catch(exception(SSOProviderType.OIDC), host);
    expect(new URL(response.redirect.mock.calls[0][0]).origin).toBe('https://app.example');
  });
});
