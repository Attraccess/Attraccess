import '@testing-library/jest-dom/vitest';
import { render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { SsoProviderType } from '@attraccess/react-query-client';
import { SSOLogin } from './ssoLogin';
import { useCallbackURL } from './use-sso-callback-url';

vi.mock('@attraccess/react-query-client', () => ({
  SsoProviderType: { OIDC: 'OIDC', SAML: 'SAML' },
  useGetAllSsoProviders: () => ({ data: [{ id: 3, name: 'University', type: 'OIDC' }], isLoading: false }),
}));
vi.mock('./ssoLinkingRequiredModal', () => ({ SSOLinkingRequiredModal: () => null }));

describe('SSOLogin', () => {
  it('offers each provider as one link, which leaves an earlier error out of the page to return to', () => {
    window.history.replaceState({}, '', '/resources/7?tab=usage&ssoError=SsoSignInFailed');
    render(
      <MemoryRouter>
        <SSOLogin />
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: 'Login with University' });
    expect(link.querySelector('button')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    const returnTo = new URL(link.getAttribute('href') as string).searchParams.get('redirectTo');
    expect(returnTo).toBe(`${window.location.origin}/resources/7?tab=usage`);
  });

  it('keeps the whole page to return to when it is handed over, as account linking does', () => {
    const page = 'https://app.example.test/resources/7?tab=usage&from=mail';
    const { result } = renderHook(() => useCallbackURL(3, SsoProviderType.OIDC, `${page}&ssoError=SsoSignInFailed`));

    expect([...new URL(result.current).searchParams]).toEqual([['redirectTo', page]]);
  });
});
