import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChangePasswordForm } from './index';

const state = vi.hoisted(() => ({
  options: undefined as object | undefined,
  isError: false,
  mutate: vi.fn(),
  refetch: vi.fn(),
  success: vi.fn(),
  apiError: vi.fn(),
  callbacks: {} as { onSuccess: () => void; onError: (error: unknown) => void; onSettled: () => void },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError }),
}));
vi.mock('../../../components/PasswordField', () => ({
  PasswordField: (props: {
    value: string;
    onValueChange: (value: string) => void;
    confirmationValue: string;
    onConfirmationChange: (value: string) => void;
    serverErrors: unknown[];
  }) => (
    <>
      <input aria-label="new" value={props.value} onChange={(e) => props.onValueChange(e.target.value)} />
      <input
        aria-label="confirmation"
        value={props.confirmationValue}
        onChange={(e) => props.onConfirmationChange(e.target.value)}
      />
      <output>{props.serverErrors.length}</output>
    </>
  ),
}));
vi.mock('../../../components/OneTimeCodeInput', () => ({
  OneTimeCodeInput: (props: { value: string; onChange: (value: string) => void }) => (
    <input aria-label="code" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
  ),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetIdentityCheckOptions: () => ({ data: state.options, isError: state.isError, refetch: state.refetch }),
  useChangeMyPassword: (_key: unknown, callbacks: typeof state.callbacks) => {
    state.callbacks = callbacks;
    return { mutate: state.mutate, isPending: false };
  },
}));

const account = (overrides = {}) => ({
  requirement: 'required',
  methods: ['password'],
  twoFactorCodeRequired: false,
  isSsoUser: false,
  ...overrides,
});
const field = (name: string) =>
  name === 'current'
    ? (document.querySelector('input[autocomplete="current-password"]') as HTMLInputElement)
    : (screen.getByLabelText(name) as HTMLInputElement);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const save = () => screen.getByRole('button', { name: 'save' });

beforeEach(() => {
  vi.clearAllMocks();
  state.options = account();
  state.isError = false;
});
afterEach(cleanup);

it('sends the old and the new password once both are complete, and says what else happens', () => {
  render(<ChangePasswordForm username="member" />);
  expect(screen.getByText('effects')).toBeTruthy();
  type('new', 'next');
  type('confirmation', 'next');
  expect(save()).toBeDisabled();
  type('current', 'old');
  type('confirmation', 'different');
  expect(save()).toBeDisabled();
  type('confirmation', 'next');
  fireEvent.click(save());
  expect(state.mutate).toHaveBeenCalledWith({ body: { currentPassword: 'old', password: 'next' } });

  act(() => state.callbacks.onSuccess());
  expect(state.success).toHaveBeenCalledWith({ title: 'success.title', description: 'success.description' });
  for (const name of ['current', 'new', 'confirmation']) expect(field(name)).toHaveValue('');
});

it('asks for the authenticator code when the account uses one, and clears it after an attempt', () => {
  state.options = account({ twoFactorCodeRequired: true });
  render(<ChangePasswordForm username="member" />);
  type('current', 'old');
  type('new', 'next');
  type('confirmation', 'next');
  expect(save()).toBeDisabled();
  type('code', '12345');
  expect(save()).toBeDisabled();
  type('code', '123456');
  fireEvent.click(save());
  expect(state.mutate).toHaveBeenCalledWith({
    body: { currentPassword: 'old', password: 'next', twoFactorCode: '123456' },
  });
  const refusal = new Error('TwoFactorInvalidCode');
  act(() => {
    state.callbacks.onError(refusal);
    state.callbacks.onSettled();
  });
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error: refusal }));
  // Two-factor may have been turned on or off elsewhere, so the form asks again what it needs.
  expect(state.refetch).toHaveBeenCalledTimes(1);
  expect(field('code')).toHaveValue('');
  expect(field('new')).toHaveValue('next');
});

it.each([
  ['an SSO user to the company', account({ methods: ['sso'], isSsoUser: true }), 'ssoHint'],
  ['a user without a password to the reset link', account({ methods: ['passkey'] }), 'noPasswordHint'],
])('points %s', (_name, options, hint) => {
  state.options = options;
  render(<ChangePasswordForm username="member" />);
  expect(screen.getByText(hint)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'save' })).toBeNull();
});

it('shows that the options could not be loaded', () => {
  state.options = undefined;
  const view = render(<ChangePasswordForm username="member" />);
  expect(screen.queryByRole('alert')).toBeNull();
  state.isError = true;
  view.rerender(<ChangePasswordForm username="member" />);
  expect(screen.getByRole('alert')).toHaveTextContent('loadFailed');
});
