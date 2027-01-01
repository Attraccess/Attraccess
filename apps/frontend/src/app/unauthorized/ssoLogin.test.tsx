import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { SSOLogin } from './ssoLogin';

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
});
