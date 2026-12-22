import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IdentityCheck } from './IdentityCheck';
import { useIdentityCheck } from './useIdentityCheck';

const state = vi.hoisted(() => ({
  options: undefined as object | undefined,
  isError: false,
  refetch: vi.fn(),
  passkeyOptions: vi.fn(),
  authenticate: vi.fn(),
  supported: true,
  toast: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
}));
vi.mock('../../../api', () => ({ getBaseUrl: () => 'https://api.example' }));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({ apiError: state.toast }) }));
vi.mock('../../../components/OneTimeCodeInput', () => ({
  OneTimeCodeInput: (props: { value: string; onChange: (value: string) => void }) => (
    <input aria-label="code" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
  ),
}));
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => state.supported,
  startAuthentication: state.authenticate,
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetIdentityCheckOptions: () => ({ data: state.options, isError: state.isError, refetch: state.refetch }),
  getIdentityCheckPasskeyOptions: state.passkeyOptions,
}));

const offers = (methods: string[], overrides = {}) => ({
  requirement: 'required',
  methods,
  twoFactorCodeRequired: false,
  ssoProvider: methods.includes('sso') ? { id: 3, type: 'OIDC', name: 'Company' } : null,
  ssoConfirmed: false,
  ...overrides,
});
/** A form as the email and passkey sections build it. */
function Form() {
  const identityCheck = useIdentityCheck();
  return (
    <>
      <IdentityCheck state={identityCheck} section="profile" />
      <output data-testid="ready">{String(identityCheck.isReady)}</output>
      <output data-testid="body">{JSON.stringify(identityCheck.body)}</output>
      <button onClick={identityCheck.reset}>reset</button>
    </>
  );
}
const ready = () => screen.getByTestId('ready').textContent === 'true';
const body = () => JSON.parse(screen.getByTestId('body').textContent as string);
const passwordField = () => document.querySelector('input[autocomplete="current-password"]') as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  state.isError = false;
  state.supported = true;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('takes the password and the authenticator code, and forgets them after use', () => {
  state.options = offers(['password'], { twoFactorCodeRequired: true });
  render(<Form />);
  fireEvent.change(passwordField(), { target: { value: 'old' } });
  expect(ready()).toBe(false);
  // A partial code would only cost one of the attempts before the lockout.
  fireEvent.change(screen.getByLabelText('code'), { target: { value: '12345' } });
  expect(ready()).toBe(false);
  fireEvent.change(screen.getByLabelText('code'), { target: { value: '123456' } });
  expect(ready()).toBe(true);
  expect(body()).toEqual({
    identityCheck: { method: 'password', currentPassword: 'old', twoFactorCode: '123456' },
  });
  fireEvent.click(screen.getByText('reset'));
  expect(ready()).toBe(false);
  expect(passwordField()).toHaveValue('');
  expect(state.refetch).toHaveBeenCalled();
});

it('offers a choice only between the methods of this account', () => {
  state.options = offers(['password', 'passkey']);
  const view = render(<Form />);
  expect(screen.getAllByText(/^methods\./).map((node) => node.textContent)).toEqual([
    'methods.password',
    'methods.passkey',
  ]);
  fireEvent.click(screen.getByText('methods.passkey'));
  expect(passwordField()).toBeNull();
  expect(screen.getByRole('button', { name: 'passkey.button' })).toBeTruthy();
  view.unmount();
  state.options = offers(['passkey']);
  render(<Form />);
  expect(screen.queryByText(/^methods\./)).toBeNull();
});

it('confirms with a passkey', async () => {
  state.options = offers(['passkey']);
  state.passkeyOptions.mockResolvedValue({ data: { options: { challenge: 'challenge' } } });
  state.authenticate.mockResolvedValue({ id: 'credential' });
  render(<Form />);
  fireEvent.click(screen.getByRole('button', { name: 'passkey.button' }));
  expect(await screen.findByText('passkey.confirmed')).toHaveFocus();
  expect(state.authenticate).toHaveBeenCalledWith({ optionsJSON: { challenge: 'challenge' } });
  expect(body()).toEqual({ identityCheck: { method: 'passkey', passkeyResponse: { id: 'credential' } } });
  expect(ready()).toBe(true);
});

it.each([
  ['NotAllowedError', 0],
  ['NetworkError', 1],
])('stays unconfirmed after %s', async (name, toasts) => {
  state.options = offers(['passkey']);
  state.passkeyOptions.mockResolvedValue({ data: { options: {} } });
  state.authenticate.mockRejectedValue(Object.assign(new Error('failed'), { name }));
  render(<Form />);
  fireEvent.click(screen.getByRole('button', { name: 'passkey.button' }));
  await waitFor(() => expect(state.authenticate).toHaveBeenCalled());
  await waitFor(() => expect(state.toast).toHaveBeenCalledTimes(toasts));
  expect(ready()).toBe(false);
});

it('explains that this browser has no passkeys', () => {
  state.supported = false;
  state.options = offers(['passkey']);
  render(<Form />);
  expect(screen.getByText('passkey.unsupported')).toBeTruthy();
});

it('sends an SSO user to the provider and back to the same section', () => {
  const assign = vi.fn();
  vi.stubGlobal('location', { href: 'https://app.example/account', assign });
  state.options = offers(['sso']);
  render(<Form />);
  expect(ready()).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'sso.button' }));
  const target = new URL(assign.mock.calls[0][0]);
  expect(target.origin + target.pathname).toBe('https://api.example/api/auth/sso/OIDC/3/login');
  expect(Object.fromEntries(target.searchParams)).toEqual({
    redirectTo: 'https://app.example/account?section=profile',
    purpose: 'identity-check',
  });
});

it('continues once the server holds the SSO confirmation', () => {
  state.options = offers(['sso'], { ssoConfirmed: true });
  render(<Form />);
  expect(screen.getByText('sso.confirmed')).toBeTruthy();
  expect(ready()).toBe(true);
  expect(body()).toEqual({ identityCheck: { method: 'sso' } });
});

it('asks nothing when there is nothing to check, and points to the reset link without any method', () => {
  state.options = offers([], { requirement: 'not_required' });
  const view = render(<Form />);
  expect(ready()).toBe(true);
  expect(body()).toEqual({});
  expect(screen.queryByRole('group')).toBeNull();
  view.unmount();
  state.options = offers([], { requirement: 'unavailable' });
  render(<Form />);
  expect(screen.getByText('noLocalPassword')).toBeTruthy();
  expect(ready()).toBe(false);
});

it('stays closed while the options load or cannot be loaded', () => {
  state.options = undefined;
  const view = render(<Form />);
  expect(ready()).toBe(false);
  state.isError = true;
  view.rerender(<Form />);
  expect(screen.getByRole('alert')).toHaveTextContent('loadFailed');
  expect(ready()).toBe(false);
});

it('falls back to an offered method when the chosen one is gone, such as a deleted passkey', () => {
  state.options = offers(['password', 'passkey']);
  const view = render(<Form />);
  fireEvent.click(screen.getByRole('option', { name: 'methods.passkey' }));
  expect(body()).toEqual({ identityCheck: { method: 'passkey' } });
  state.options = offers(['password']);
  view.rerender(<Form />);
  expect(body()).toEqual({ identityCheck: { method: 'password' } });
  expect(passwordField()).toBeInTheDocument();
});
