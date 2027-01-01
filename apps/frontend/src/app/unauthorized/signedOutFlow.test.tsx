import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { Providers } from '@attraccess/ui';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import { ToastProvider } from '../../components/toastProvider';
import { RegistrationConfirmation } from './RegistrationConfirmation';
import { SignedOutPage } from './SignedOutPage';
import { Unauthorized } from './unauthorized';
import { useSignInMemory } from './useSignInMemory';

/** The pages before sign-in with their real forms and texts; only the server's answers are stand-ins. */
type Options = { onError?: (error: unknown) => void; onSettled?: () => void };
const server = vi.hoisted(() => ({ login: vi.fn(), resend: undefined as undefined | Options }));

vi.mock('../../hooks/useAuth', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return {
    useAuth: () => ({ isAuthenticated: false }),
    useLogin: () => useMutation({ mutationFn: (data: unknown) => server.login(data) }),
  };
});
vi.mock('@attraccess/react-query-client', () => {
  const idle = () => ({ mutate: vi.fn(), isPending: false });
  return {
    AuthenticationType: { LOCAL_PASSWORD: 'LOCAL_PASSWORD' },
    useFindManyKey: 'users',
    useGetFirstTimeSetupStatus: () => ({ data: { available: false }, isLoading: false }),
    useIsLocalSignupEnabled: () => ({ data: { value: true }, isError: false }),
    useGetAllSsoProviders: () => ({ data: [] }),
    useGetPublicPasswordPolicy: () => ({ data: undefined }),
    useCreateOneUser: idle,
    useRequestPasswordReset: idle,
    useChangeUnverifiedEmail: idle,
    useResendVerificationEmail: (_key: unknown, options: Options) => {
      server.resend = options;
      return idle();
    },
    useResendVerificationEmailByCredentials: idle,
  };
});
vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: () => false }));
vi.mock('./ssoLinkingRequiredModal', () => ({ SSOLinkingRequiredModal: () => null }));
vi.mock('./unauthorized-layout/layout', () => ({
  UnauthorizedLayout: ({ children }: { children: ReactNode }) => (
    <main>
      <LanguageSwitch />
      {children}
    </main>
  ),
}));

function Address() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="address">{pathname + search}</output>
      <button onClick={() => navigate(-1)}>Browser back</button>
    </>
  );
}

function open(entry: string | { pathname: string; state: unknown }, register: ReactNode = null) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <Providers>
          <ToastProvider>
            <Routes>
              <Route path="/register" element={register ?? <SignedOutPage view="register" />} />
              <Route path="/forgot-password" element={<SignedOutPage view="forgotPassword" />} />
              <Route path="*" element={<Unauthorized />} />
            </Routes>
            <Address />
          </ToastProvider>
        </Providers>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const refusal = (message: string) => Object.assign(new Error(message), { body: { message } });
const link = (name: string) => screen.getByRole('link', { name });
const identifier = () => screen.getByLabelText('Email or username');

beforeEach(() => {
  server.login.mockReset();
  useSignInMemory.setState({ identifier: '' });
  useTranslationState.setState({ language: 'en', explicitLanguage: undefined });
  localStorage.clear();
});

describe('the wanted address', () => {
  it.each([
    ['Create an account', '/register', 'Sign in'],
    ['Forgot password?', '/forgot-password', 'Back to sign in'],
  ])('is there again after "%s" and the link back', async (offer, page, back) => {
    const user = open('/resources/5?x=1');
    await user.click(link(offer));
    expect(screen.getByTestId('address')).toHaveTextContent(new RegExp(`^${page}$`));
    await user.click(link(back));
    expect(screen.getByTestId('address')).toHaveTextContent('/resources/5?x=1');
  });

  it('is where "Back to sign in" leads after registering', () => {
    open(
      { pathname: '/register', state: { returnTo: '/resources/5?x=1' } },
      <RegistrationConfirmation email="jane@example.org" username="jane" password="secret" />,
    );
    expect(link('Back to sign in')).toHaveAttribute('href', '/resources/5?x=1');
  });
});

describe('the typed identifier', () => {
  it.each(['link', 'browser'])('goes to "Forgot password" and comes back corrected (%s)', async (way) => {
    const user = open('/');
    await user.type(identifier(), 'jnae@example.org');
    await user.click(link('Forgot password?'));
    const email = screen.getByLabelText('Email address');
    expect(email).toHaveValue('jnae@example.org');

    await user.clear(email);
    await user.type(email, 'jane@example.org');
    await user.click(way === 'link' ? link('Back to sign in') : screen.getByRole('button', { name: 'Browser back' }));
    expect(identifier()).toHaveValue('jane@example.org');
  });

  it('stays at sign-in when it is a username', async () => {
    const user = open('/');
    await user.type(identifier(), 'jane');
    await user.click(link('Forgot password?'));
    expect(screen.getByLabelText('Email address')).toHaveValue('');
    await user.click(link('Back to sign in'));
    expect(identifier()).toHaveValue('jane');
  });
});

describe('changing the language', () => {
  const switchToGerman = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Language: EN' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Deutsch' }));
  };
  const signIn = async (user: ReturnType<typeof userEvent.setup>, error: string) => {
    server.login.mockRejectedValue(refusal(error));
    await user.type(identifier(), 'jane@example.org');
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
  };

  it('keeps what was typed and translates the errors on the page', async () => {
    const user = open('/');
    await signIn(user, 'UserEmailNotVerifiedException');
    await screen.findByText('Email not verified');
    act(() => server.resend?.onError?.(refusal('EmailSendFailed')));
    const english = screen.getByTestId('resend-error-alert').textContent;

    await switchToGerman(user);

    expect(screen.getByText('E-Mail nicht verifiziert')).toBeInTheDocument();
    expect(screen.getByTestId('resend-error-alert').textContent).not.toBe(english);
    expect(screen.getByLabelText('E-Mail oder Benutzername')).toHaveValue('jane@example.org');
    expect(screen.getByLabelText('Passwort')).toHaveValue('secret');
  });

  it('keeps the two-factor step and its digits', async () => {
    const user = open('/');
    await signIn(user, 'TwoFactorRequired');
    await user.type(await screen.findByRole('textbox', { name: 'Authenticator code' }), '123');

    await switchToGerman(user);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Code eingeben');
    expect(screen.getByRole('textbox', { name: 'Authenticator-Code' })).toHaveValue('123');
  });
});
