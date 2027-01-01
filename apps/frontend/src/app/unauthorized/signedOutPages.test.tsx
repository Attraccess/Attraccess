import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SignedOutPage } from './SignedOutPage';
import { Unauthorized } from './unauthorized';

const state = vi.hoisted(() => ({
  authenticated: false,
  signup: undefined as undefined | { value: boolean },
  signupFailed: false,
  setup: { available: false } as undefined | { available: boolean },
  providers: [] as { id: number; name: string; type: string }[],
  passkeys: false,
  refetch: vi.fn(),
}));

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: state.authenticated }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetFirstTimeSetupStatus: () => ({ data: state.setup, isLoading: !state.setup }),
  useIsLocalSignupEnabled: () => ({
    data: state.signup,
    isError: state.signupFailed,
    isFetching: !state.signup && !state.signupFailed,
    refetch: state.refetch,
  }),
  useGetAllSsoProviders: () => ({ data: state.providers, isLoading: false }),
}));
vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: () => state.passkeys }));
vi.mock('./passkeyLogin', () => ({ PasskeyLogin: () => <p>Passkey login</p> }));
vi.mock('./ssoLogin', () => ({
  SSOLogin: ({ redirectTo }: { redirectTo?: string }) => <p data-testid="sso">{redirectTo ?? 'this page'}</p>,
}));
vi.mock('./ssoLinkingRequiredModal', () => ({ SSOLinkingRequiredModal: () => <p>Link your account</p> }));
vi.mock('./unauthorized-layout/layout', () => ({
  UnauthorizedLayout: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('./loginForm', () => ({
  LoginForm: ({ notices, alternatives, signup }: Record<string, ReactNode>) => (
    <div>
      {notices}
      Local login{alternatives}
      {signup}
    </div>
  ),
}));
vi.mock('./registrationForm', () => ({
  RegistrationForm: ({ alternatives }: { alternatives?: ReactNode }) => (
    <div>
      <h1>Registration</h1>
      {alternatives}
    </div>
  ),
}));
vi.mock('./password-reset/passwordResetForm', () => ({ PasswordResetForm: () => <div>Password reset</div> }));

function Address() {
  const { pathname, search, state: entryState } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="address">{pathname + search}</output>
      <output data-testid="entry-state">{JSON.stringify(entryState)}</output>
      <button onClick={() => navigate(-1)}>Browser back</button>
    </>
  );
}

type Entry = string | { pathname: string; state: unknown };

const pages = (...entries: Entry[]) => (
  <MemoryRouter initialEntries={entries}>
    <Routes>
      <Route path="/register" element={<SignedOutPage view="register" />} />
      <Route path="/forgot-password" element={<SignedOutPage view="forgotPassword" />} />
      <Route path="/first-time-setup" element={<p>First-time setup</p>} />
      <Route path="*" element={<Unauthorized />} />
    </Routes>
    <Address />
  </MemoryRouter>
);

/** Opens the last address; the ones before it are what Back leads to. */
const open = (...entries: Entry[]) => render(pages(...entries));

const address = () => screen.getByTestId('address');

beforeEach(() => {
  state.authenticated = false;
  state.signup = { value: true };
  state.signupFailed = false;
  state.setup = { available: false };
  state.providers = [];
  state.passkeys = false;
  state.refetch.mockReset();
  localStorage.clear();
});

describe('the other ways to sign in', () => {
  it('shows neither "or" nor a button when there is none', () => {
    open('/');
    expect(screen.queryByText('or')).toBeNull();
    expect(screen.queryByTestId('sso')).toBeNull();
    expect(screen.queryByText('Passkey login')).toBeNull();
  });

  it('offers SSO and passkey below "or" at sign-in', () => {
    state.providers = [{ id: 1, name: 'Company', type: 'OIDC' }];
    state.passkeys = true;
    open('/');
    expect(screen.getByText('or')).toBeInTheDocument();
    expect(screen.getByText('Passkey login')).toBeInTheDocument();
    expect(screen.getByTestId('sso')).toHaveTextContent('this page');
  });

  it('offers no passkey on the registration page', () => {
    state.passkeys = true;
    open('/register');
    expect(screen.getByText('Registration')).toBeInTheDocument();
    expect(screen.queryByText('or')).toBeNull();
    expect(screen.queryByText('Passkey login')).toBeNull();
  });

  it('sends SSO from the registration page back to the wanted address', () => {
    state.providers = [{ id: 1, name: 'Company', type: 'OIDC' }];
    open({ pathname: '/register', state: { returnTo: '/resources/5?x=1' } });
    expect(screen.getByTestId('sso')).toHaveTextContent(`${window.location.origin}/resources/5?x=1`);
  });
});

describe('/forgot-password', () => {
  it('shows only the reset form, without the other ways to sign in', () => {
    state.providers = [{ id: 1, name: 'Company', type: 'OIDC' }];
    state.passkeys = true;
    open('/forgot-password');
    expect(screen.getByText('Password reset')).toBeInTheDocument();
    expect(screen.queryByText(/Local login/)).toBeNull();
    expect(screen.queryByText('or')).toBeNull();
    expect(screen.queryByTestId('sso')).toBeNull();
    expect(screen.queryByText('Passkey login')).toBeNull();
  });
});

describe('on every page before sign-in', () => {
  it.each(['/resources/5', '/register', '/forgot-password'])('%s leads to an open first-time setup', async (path) => {
    state.setup = { available: true };
    open(path);
    expect(await screen.findByText('First-time setup')).toBeInTheDocument();
  });

  it.each(['/resources/5', '/register', '/forgot-password'])('%s opens the account-linking dialog', (path) => {
    open(`${path}?accountLinking=required`);
    expect(screen.getByText('Link your account')).toBeInTheDocument();
  });
});

describe('/register', () => {
  it('keeps the wanted address through the detour and Back', async () => {
    const user = userEvent.setup();
    open('/resources/5?x=1');

    await user.click(screen.getByRole('link', { name: 'Create an account' }));
    expect(address()).toHaveTextContent(/^\/register$/);
    await user.click(screen.getByRole('button', { name: 'Browser back' }));

    expect(address()).toHaveTextContent('/resources/5?x=1');
  });

  it('leads to sign-in with a notice, and out of the history, when registration is off', async () => {
    state.signup = { value: false };
    open('/register');

    expect(await screen.findByText('You cannot create an account here yourself')).toBeInTheDocument();
    expect(address()).toHaveTextContent(/^\/$/);
    expect(screen.queryByText('Registration')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Create an account' })).toBeNull();
  });

  it.each(['/register', '/Register', '/%72egister/'])('leaves %s for good when registration is off', async (path) => {
    state.signup = { value: false };
    const user = userEvent.setup();
    open('/before', path);
    expect(await screen.findByText('You cannot create an account here yourself')).toBeInTheDocument();
    expect(address()).toHaveTextContent(/^\/$/);
    // The entry no longer says so: a reload, or Back to it, does not bring the notice up again.
    await waitFor(() => expect(screen.getByTestId('entry-state')).toHaveTextContent('null'));

    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(address()).toHaveTextContent('/before');
  });

  it('keeps the form when registration is switched off while it is open', () => {
    const view = open('/register');
    state.signup = { value: false };
    view.rerender(pages('/register'));
    expect(screen.getByText('Registration')).toBeInTheDocument();
    expect(address()).toHaveTextContent('/register');
  });

  it('leaves the focus alone when a later check of the setting fails', async () => {
    const view = open('/register');
    state.signupFailed = true;
    view.rerender(pages('/register'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.body).toHaveFocus();
  });

  it('shows a loading state while first-time setup may still be open', () => {
    state.setup = undefined;
    open('/register');
    expect(screen.getByRole('status', { name: 'Loading the registration page' })).toBeInTheDocument();
    expect(screen.queryByText('Registration')).toBeNull();
  });

  it('keeps the focus on "Try again" while it runs, then moves it to the heading of the form', async () => {
    state.signup = undefined;
    state.signupFailed = true;
    const user = userEvent.setup();
    const view = open('/register');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    state.signupFailed = false;
    view.rerender(pages('/register'));
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute('aria-disabled', 'true');

    state.signup = { value: true };
    view.rerender(pages('/register'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Registration' })).toHaveFocus());
  });

  it('shows a loading state, not the form, until the setting is known', () => {
    state.signup = undefined;
    open('/register');
    expect(document.querySelector('[data-cy="registration-loading"]')).not.toBeNull();
    expect(screen.queryByText('Registration')).toBeNull();
  });

  it('offers to try again when the setting cannot be loaded, without claiming registration is off', async () => {
    state.signup = undefined;
    state.signupFailed = true;
    const user = userEvent.setup();
    open('/register');

    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    expect(screen.queryByText(/cannot create an account/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.refetch).toHaveBeenCalledTimes(1);
  });
});

describe('signed-in people', () => {
  it.each(['/register', '/forgot-password'])('go on from %s into the app', (path) => {
    state.authenticated = true;
    open({ pathname: path, state: { returnTo: '/resources/5' } });
    expect(address()).toHaveTextContent('/resources/5');
    expect(screen.queryByText('Registration')).toBeNull();
    expect(screen.queryByText('Password reset')).toBeNull();
  });

  it.each(['/Register', '/Forgot-Password'])('go on from %s too, however it is written', (path) => {
    state.authenticated = true;
    open(path);
    expect(address()).toHaveTextContent(/^\/$/);
  });

  it('are not led out of the app by a tampered history entry', () => {
    state.authenticated = true;
    open({ pathname: '/register', state: { returnTo: '//evil.example' } });
    expect(address()).toHaveTextContent(/^\/$/);
  });
});

it('shows why an SSO sign-in failed', () => {
  open('/?ssoError=SsoSignInFailed');
  expect(document.querySelector('[data-cy="sso-login-error-alert"]')).toBeInTheDocument();
});

it('shows sign-in at an address made only of slashes', () => {
  open('//');
  expect(screen.getByText(/Local login/)).toBeInTheDocument();
});
