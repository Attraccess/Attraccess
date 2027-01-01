import '@testing-library/jest-dom/vitest';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { LoginForm } from './loginForm';
import { SignupOffer } from './SignupOffer';
import { useSignInMemory } from './useSignInMemory';
import { TestWrapper } from '../../test-utils/wrappers';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

const loginMock = vi.fn();
const resendMutateMock = vi.fn();
const resendByCredentialsMock = vi.fn();
const changeMutateMock = vi.fn();
let changeOnSuccess: (() => void) | undefined;
const locale = vi.hoisted(() => ({ current: 'en' }));
const pending = vi.hoisted(() => ({ login: false, resend: false }));
const signup = vi.hoisted(() => ({ enabled: true, state: 'loaded' as 'loaded' | 'loading' | 'failed' }));
const labels = { en, de };
let loginError: Error | null = null;
let resendOnSuccess: (() => void) | undefined;
let resendOnError: ((error: unknown) => void) | undefined;
type ResendOptions = { onSuccess?: () => void; onError?: (error: unknown) => void; onSettled?: () => void };
let byCredentials: ResendOptions | undefined;

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: (locales: Record<string, Record<string, unknown>>) => {
      const translations = locales[locale.current];
      const lookup = (key: string) =>
        key
          .split('.')
          .reduce<unknown>(
            (value, part) =>
              value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined,
            translations,
          );
      const t = (key: string, vars?: Record<string, unknown>) => {
        const value = lookup(key);
        if (typeof value !== 'string') return key;
        return Object.entries(vars ?? {}).reduce(
          (result, [name, replacement]) => result.replaceAll(`{{${name}}}`, String(replacement)),
          value,
        );
      };
      const tExists = (key: string) => lookup(key) !== undefined;
      return { t, tExists };
    },
  }))()),
}));

vi.mock('../../utils/live-updates', () => ({ resumeLiveUpdates: vi.fn(), stopLiveUpdates: vi.fn() }));

vi.mock('@attraccess/react-query-client', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return {
    UseGetCurrentKeyFn: () => ['current-user'],
    useCreateSession: (_mutationKey: unknown, options: { onSuccess?: () => void }) => {
      const mutation = useMutation({
        mutationFn: (data: { body: unknown }) => loginMock(data.body),
        onSuccess: options.onSuccess,
      });
      return { ...mutation, isPending: mutation.isPending || pending.login, error: mutation.error ?? loginError };
    },
    ApiError: class ApiError extends Error {
      body: Record<string, unknown>;
      constructor(message: string, body: Record<string, unknown>) {
        super(message);
        this.body = body;
      }
    },
    useIsLocalSignupEnabled: () => ({
      data: signup.state === 'loaded' ? { value: signup.enabled } : undefined,
      isLoading: signup.state === 'loading',
    }),
    useChangeUnverifiedEmail: (_mutationKey: unknown, options: { onSuccess?: () => void }) => {
      changeOnSuccess = options?.onSuccess;
      return { mutate: changeMutateMock, isPending: false };
    },
    useResendVerificationEmailByCredentials: (_mutationKey: unknown, options: ResendOptions) => {
      byCredentials = options;
      return { mutate: resendByCredentialsMock, isPending: false };
    },
    useResendVerificationEmail: (
      _mutationKey: unknown,
      options: { onSuccess?: () => void; onError?: (error: unknown) => void },
    ) => {
      resendOnSuccess = options?.onSuccess;
      resendOnError = options?.onError;
      return { mutate: resendMutateMock, isPending: pending.resend };
    },
  };
});

vi.mock('../../utils/apiError', () => ({
  getTranslationKeyForApiError: ({ error }: { error: { body?: { message?: string } } }) => {
    const message = error?.body?.message;
    if (message === 'UserEmailNotVerifiedException') {
      return { key: 'api.UserEmailNotVerifiedException' };
    }
    if (message === 'TooManyAuthAttempts') {
      return { key: 'api.TooManyAuthAttempts' };
    }
    return { key: 'api.generic' };
  },
}));

function renderLogin() {
  return render(<LoginForm signup={<SignupOffer />} />, { wrapper: TestWrapper });
}

/** A sign-in the server refuses because the address is not confirmed, with what was typed. */
async function signInUnverified(identifier: string) {
  const user = userEvent.setup();
  renderLogin();
  await user.type(screen.getByLabelText(labels.en.username), identifier);
  await user.type(screen.getByLabelText(labels.en.password), 'secret-password');
  loginMock.mockRejectedValue(
    Object.assign(new Error('Forbidden'), { body: { message: 'UserEmailNotVerifiedException' } }),
  );
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByTestId('resend-verification-button');
  return user;
}

describe('LoginForm – resend verification email', () => {
  beforeEach(() => {
    loginMock.mockReset();
    resendMutateMock.mockReset();
    resendByCredentialsMock.mockReset();
    useSignInMemory.setState({ identifier: '' });
    changeMutateMock.mockReset();
    loginError = null;
    resendOnSuccess = undefined;
    resendOnError = undefined;
    locale.current = 'en';
    useTranslationState.setState({ language: 'en' });
    pending.login = false;
    pending.resend = false;
    signup.enabled = true;
    signup.state = 'loaded';
    window.localStorage.clear();
  });

  it('does not show resend section when there is no login error', () => {
    renderLogin();

    expect(screen.queryByTestId('resend-verification-section')).not.toBeInTheDocument();
    expect(screen.queryByTestId('resend-verification-button')).not.toBeInTheDocument();
  });

  it('uses descriptive navigation and action labels', () => {
    renderLogin();

    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register');
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/forgot-password');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('keeps the sign-in action visible and named while pending', () => {
    pending.login = true;
    renderLogin();

    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button).toBeDisabled();
  });

  it('keeps the resend action visible and named while pending', () => {
    pending.resend = true;
    const apiError = new Error('Forbidden') as Error & { body: Record<string, unknown> };
    apiError.body = { message: 'UserEmailNotVerifiedException' };
    loginError = apiError;
    renderLogin();

    const button = screen.getByRole('button', { name: 'Resend verification email' });
    // Not `disabled`, which would drop the keyboard focus.
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it.each([
    ['on', 'loaded', true],
    ['off', 'loaded', false],
    ['still loading', 'loading', false],
    ['failed to load', 'failed', false],
  ] as const)('shows the form at once with self-registration %s', (_name, state, offersSignup) => {
    signup.state = state;
    signup.enabled = offersSignup;
    renderLogin();

    expect(screen.getByLabelText('Email or username')).toBeVisible();
    expect(screen.getByLabelText('Password')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Create an account' }) !== null).toBe(offersSignup);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.title);
    signup.state = 'loaded';
  });

  it('keeps room for the sign-up offer while unknown, but none once this browser saw it off', () => {
    signup.state = 'loading';
    const first = renderLogin();
    expect(screen.getByText(en.noAccount).closest('p')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText(en.noAccount).closest('p')).toHaveClass('invisible');
    first.unmount();

    signup.state = 'loaded';
    signup.enabled = false;
    const answered = renderLogin();
    expect(screen.queryByText(en.noAccount)).not.toBeInTheDocument();
    answered.unmount();

    signup.state = 'loading';
    renderLogin();
    expect(screen.queryByText(en.noAccount)).not.toBeInTheDocument();
  });

  it('renders descriptive German navigation, field, recovery, and resend labels', () => {
    locale.current = 'de';
    const apiError = new Error('Forbidden') as Error & { body: Record<string, unknown> };
    apiError.body = { message: 'UserEmailNotVerifiedException' };
    loginError = apiError;

    renderLogin();

    expect(screen.getByText(labels.de.noAccount)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Konto erstellen' })).toBeInTheDocument();
    expect(screen.getByLabelText(labels.de.username)).toBeInTheDocument();
    expect(screen.getByLabelText(labels.de.password)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Passwort vergessen?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anmelden' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verifizierungs-E-Mail erneut senden' })).toBeInTheDocument();
  });

  it('does not show resend section for other login errors', () => {
    const apiError = new Error('Unauthorized') as Error & { body: Record<string, unknown> };
    apiError.body = { message: 'UnkownUserOrPasswordException' };
    loginError = apiError;

    renderLogin();

    expect(screen.queryByTestId('resend-verification-section')).not.toBeInTheDocument();
  });

  it.each([
    ['en', 'Please wait 17 seconds before trying again.'],
    ['de', 'Bitte warten Sie 17 Sekunden, bevor Sie es erneut versuchen.'],
  ] as const)('shows the rate-limit retry time in %s', (language, message) => {
    locale.current = language;
    // The waiting time is worded in the app's language.
    useTranslationState.setState({ language });
    const apiError = new Error('Too many attempts') as Error & { body: Record<string, unknown> };
    apiError.body = { message: 'TooManyAuthAttempts', retryAfterSeconds: 17 };
    loginError = apiError;

    renderLogin();

    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it('sends the mail to the address someone signed in with, in one click and without a field', async () => {
    const user = await signInUnverified('jane@example.org');

    expect(screen.getByRole('alert')).not.toHaveTextContent(en.emailNotVerified.toAccountAddress);
    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

    expect(resendMutateMock).toHaveBeenCalledWith({ body: { email: 'jane@example.org' } });
    expect(resendByCredentialsMock).not.toHaveBeenCalled();
  });

  it('proves a username with the submitted password, and neither asks for nor shows an address', async () => {
    const user = await signInUnverified('jane');
    await user.clear(screen.getByLabelText(labels.en.password));

    expect(screen.getByRole('alert')).toHaveTextContent(en.emailNotVerified.toAccountAddress);
    expect(screen.queryByLabelText('Email address')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

    expect(resendByCredentialsMock).toHaveBeenCalledWith({
      body: { identifier: 'jane', password: 'secret-password' },
    });
    expect(resendMutateMock).not.toHaveBeenCalled();
  });

  it('reports the resend of a username without naming an address, and ignores a second press meanwhile', async () => {
    const user = await signInUnverified(' jane ');
    const button = screen.getByRole('button', { name: 'Resend verification email' });
    await user.click(button);
    await user.click(button);
    expect(resendByCredentialsMock).toHaveBeenCalledTimes(1);
    expect(resendByCredentialsMock).toHaveBeenCalledWith({
      body: { identifier: 'jane', password: 'secret-password' },
    });

    act(() => {
      byCredentials?.onSuccess?.();
      byCredentials?.onSettled?.();
    });
    expect(screen.getByTestId('resend-success-alert')).not.toHaveTextContent('@');

    await user.click(button);
    expect(resendByCredentialsMock).toHaveBeenCalledTimes(2);
    act(() => byCredentials?.onError?.(apiFailure('GenericException')));
    expect(screen.queryByTestId('resend-success-alert')).toBeNull();
    expect(screen.getByTestId('resend-error-alert')).toBeInTheDocument();
  });

  it('shows a status notice inside the error card after resend succeeds, and a failure as an alert', async () => {
    const user = await signInUnverified('jane@example.org');
    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));
    act(() => resendOnSuccess?.());

    expect(document.querySelector('[data-cy="login-form-error-alert"]')).toContainElement(
      screen.getByTestId('resend-success-alert'),
    );
    act(() => resendOnError?.(apiFailure('GenericException')));

    expect(screen.queryByTestId('resend-success-alert')).toBeNull();
    expect(screen.getByTestId('resend-error-alert')).toBeInTheDocument();
  });

  it('still shows login form elements alongside the resend section', () => {
    const apiError = new Error('Forbidden') as Error & { body: Record<string, unknown> };
    apiError.body = { message: 'UserEmailNotVerifiedException' };
    loginError = apiError;

    renderLogin();

    expect(screen.getByLabelText(labels.en.username)).toBeInTheDocument();
    expect(screen.getByLabelText(labels.en.password)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });
});

function apiFailure(message: string) {
  return Object.assign(new Error(message), { body: { message } });
}

async function submitCredentials(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Email or username'), 'alice@example.com');
  await user.type(screen.getByLabelText('Password'), ' password ');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('LoginForm credential and authenticator steps', () => {
  beforeEach(() => useSignInMemory.setState({ identifier: '' }));
  beforeEach(() => {
    signup.enabled = true;
    signup.state = 'loaded';
    locale.current = 'en';
    pending.login = false;
    pending.resend = false;
    loginMock.mockReset();
    loginError = null;
  });

  it.each(['en', 'de'] as const)(
    'says below each empty field what is missing, in %s, and sends nothing',
    async (lang) => {
      locale.current = lang;
      const user = userEvent.setup();
      renderLogin();
      const identifier = screen.getByLabelText(labels[lang].username);
      await user.type(identifier, '   ');
      await user.click(screen.getByRole('button', { name: labels[lang].signInButton }));

      expect(screen.getByText(labels[lang].required.username)).toBeVisible();
      expect(screen.getByText(labels[lang].required.password)).toBeVisible();
      expect(identifier).toHaveFocus();
      expect(loginMock).not.toHaveBeenCalled();

      await user.type(identifier, 'ada');
      expect(screen.queryByText(labels[lang].required.username)).not.toBeInTheDocument();
      expect(screen.getByText(labels[lang].required.password)).toBeVisible();
    },
  );

  it('focuses the empty password, which is not trimmed', async () => {
    loginMock.mockResolvedValue({});
    const user = userEvent.setup();
    renderLogin();
    await user.type(screen.getByLabelText('Email or username'), 'ada');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText('Password')).toHaveFocus();
    expect(loginMock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Password'), '   {enter}');
    await waitFor(() => expect(loginMock).toHaveBeenCalledWith(expect.objectContaining({ password: '   ' })));
  });

  it('returns the focus to the selected password after a failed sign-in', async () => {
    loginMock.mockRejectedValue(
      Object.assign(new Error('nope'), { body: { message: 'UnkownUserOrPasswordException' } }),
    );
    const user = userEvent.setup();
    renderLogin();
    await user.type(screen.getByLabelText('Email or username'), 'ada');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const password = screen.getByLabelText('Password') as HTMLInputElement;
    await waitFor(() => expect(password).toHaveFocus());
    expect([password.selectionStart, password.selectionEnd]).toEqual([0, 'wrong'.length]);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('reads out what is missing when the focus is already in the empty field', async () => {
    const user = userEvent.setup();
    renderLogin();
    const status = screen.getAllByRole('status')[0];
    expect(status).toBeEmptyDOMElement();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    // The focus moves to the field, whose text is read with it.
    expect(status).toBeEmptyDOMElement();

    await user.keyboard('{enter}');
    expect(status).toHaveTextContent(en.required.username);
    await user.type(screen.getByLabelText('Email or username'), 'ada');
    expect(status).toBeEmptyDOMElement();
    await user.type(screen.getByLabelText('Password'), '{enter}');
    expect(status).toHaveTextContent(en.required.password);
  });

  it('keeps an autofilled identifier when the password is missing', async () => {
    const user = userEvent.setup();
    renderLogin();
    const identifier = screen.getByLabelText('Email or username') as HTMLInputElement;
    identifier.value = 'alice@example.com';
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(identifier).toHaveValue('alice@example.com');
    expect(screen.queryByText(en.required.username)).not.toBeInTheDocument();
    expect(screen.getByText(en.required.password)).toBeVisible();
  });

  it('starts with credentials only and submits actual autofilled form values without a code', async () => {
    const user = userEvent.setup();
    renderLogin();
    expect(screen.queryByRole('textbox', { name: 'Authenticator code' })).not.toBeInTheDocument();
    const identifier = screen.getByLabelText('Email or username');
    const password = screen.getByLabelText('Password');
    expect(identifier).toHaveAttribute('name', 'username');
    expect(identifier).toHaveAttribute('autocomplete', 'username');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(password).toHaveAttribute('type', 'password');
    // Password managers may fill native input values without firing React events.
    (identifier as HTMLInputElement).value = 'alice@example.com';
    (password as HTMLInputElement).value = ' password ';
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(loginMock).toHaveBeenCalledWith({
      username: 'alice@example.com',
      password: ' password ',
      tokenLocation: 'cookie',
    });
    expect(screen.queryByRole('textbox', { name: 'Authenticator code' })).not.toBeInTheDocument();
  });

  it('keeps native autofill visible and masked when the authenticator step opens', async () => {
    loginMock.mockRejectedValue(apiFailure('TwoFactorRequired'));
    const user = userEvent.setup();
    renderLogin();
    const identifier = screen.getByLabelText('Email or username');
    const password = screen.getByLabelText('Password');
    (identifier as HTMLInputElement).value = 'alice@example.com';
    (password as HTMLInputElement).value = ' password ';
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('textbox', { name: 'Authenticator code' });
    expect(screen.getByLabelText('Email or username')).toBe(identifier);
    expect(screen.getByLabelText('Password')).toBe(password);
    expect(identifier).toHaveValue('alice@example.com');
    expect(password).toHaveValue(' password ');
    expect(password).toHaveAttribute('type', 'password');
  });

  it.each([
    'UnkownUserOrPasswordException',
    'UserEmailNotVerifiedException',
    'TwoFactorInvalidCode',
    'TwoFactorRequiredExtra',
  ])('does not challenge on %s', async (message) => {
    loginMock.mockRejectedValue(apiFailure(message));
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    expect(screen.queryByRole('textbox', { name: 'Authenticator code' })).not.toBeInTheDocument();
    expect(
      screen.getByText(message === 'UserEmailNotVerifiedException' ? 'Email not verified' : 'Server Error'),
    ).toBeInTheDocument();
  });

  it('focuses one named code control, preserves credentials, pastes leading zeroes and retries invalid codes', async () => {
    loginMock
      .mockRejectedValueOnce(apiFailure('TwoFactorRequired'))
      .mockRejectedValueOnce(apiFailure('TwoFactorInvalidCode'))
      .mockResolvedValueOnce({});
    const user = userEvent.setup();
    renderLogin();
    const identifier = screen.getByLabelText('Email or username');
    const password = screen.getByLabelText('Password');
    await submitCredentials(user);
    const code = screen.getByRole('textbox', { name: 'Authenticator code' });
    expect(screen.getByRole('group', { name: 'Authenticator code' })).toBeInTheDocument();
    expect(code).toHaveFocus();
    expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    expect(screen.queryByText('Server Error')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Email or username')).toBe(identifier);
    expect(screen.getByLabelText('Password')).toBe(password);
    expect(identifier).toHaveAttribute('readonly');
    expect(password).toHaveAttribute('readonly');
    expect(password).toHaveValue(' password ');
    await user.paste('012345');
    await waitFor(() =>
      expect(loginMock).toHaveBeenLastCalledWith({
        username: 'alice@example.com',
        password: ' password ',
        twoFactorCode: '012345',
        tokenLocation: 'cookie',
      }),
    );
    expect(code).toBeInTheDocument();
    expect(await screen.findByText('Server Error')).toBeInTheDocument();
    await user.click(code);
    await user.keyboard('{Control>}a{/Control}');
    await user.paste('065432');
    await waitFor(() =>
      expect(loginMock).toHaveBeenLastCalledWith(expect.objectContaining({ twoFactorCode: '065432' })),
    );
    expect(loginMock).toHaveBeenCalledTimes(3);
  });

  it('takes a pasted code with spaces', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired')).mockResolvedValueOnce({});
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.paste(' 123 456 ');
    await waitFor(() =>
      expect(loginMock).toHaveBeenLastCalledWith(expect.objectContaining({ twoFactorCode: '123456' })),
    );
    expect(loginMock).toHaveBeenCalledTimes(2);
  });

  it('signs in with a recovery code instead of the authenticator code, and can switch back', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired')).mockResolvedValueOnce({});
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    expect(screen.queryByRole('textbox', { name: 'Authenticator code' })).not.toBeInTheDocument();
    expect(screen.getByText('Each code works once.')).toBeInTheDocument();
    const field = screen.getByRole('textbox', { name: 'Recovery code' });
    expect(field).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Verify code' })).toBeDisabled();

    await user.type(field, 'abcde-fghjk');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));
    await waitFor(() =>
      expect(loginMock).toHaveBeenLastCalledWith({
        username: 'alice@example.com',
        password: ' password ',
        recoveryCode: 'abcde-fghjk',
        tokenLocation: 'cookie',
      }),
    );
    expect(loginMock.mock.lastCall?.[0].twoFactorCode).toBeUndefined();
  });

  it('returns the focus to the recovery code after a refused one', async () => {
    loginMock
      .mockRejectedValueOnce(apiFailure('TwoFactorRequired'))
      .mockRejectedValueOnce(apiFailure('TwoFactorInvalidCode'));
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    await user.type(screen.getByRole('textbox', { name: 'Recovery code' }), 'abcde-fghjk');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));

    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Recovery code' })).toHaveFocus());
  });

  it('goes back to the authenticator code from the recovery code field', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired'));
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    await user.click(screen.getByRole('button', { name: 'Use the authenticator code instead' }));
    expect(screen.getByRole('textbox', { name: 'Authenticator code' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Recovery code' })).not.toBeInTheDocument();
  });

  it('verifies the code as soon as the last digit is typed, and the button retries the same code', async () => {
    loginMock
      .mockRejectedValueOnce(apiFailure('TwoFactorRequired'))
      .mockRejectedValueOnce(apiFailure('TooManyAuthAttemptsException'))
      .mockResolvedValueOnce({});
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.keyboard('01234');
    expect(loginMock).toHaveBeenCalledTimes(1);
    await user.keyboard('5');
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
    expect(loginMock).toHaveBeenLastCalledWith(expect.objectContaining({ twoFactorCode: '012345' }));
    await user.click(await screen.findByRole('button', { name: 'Verify code' }));
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(3));
    expect(loginMock).toHaveBeenLastCalledWith(expect.objectContaining({ twoFactorCode: '012345' }));
  });

  it('empties the field after a rejected code, so typing the next one sends exactly one more request', async () => {
    loginMock
      .mockRejectedValueOnce(apiFailure('TwoFactorRequired'))
      .mockRejectedValueOnce(apiFailure('TwoFactorInvalidCode'))
      .mockResolvedValueOnce({});
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.keyboard('111111');
    expect(await screen.findByText('Server Error')).toBeInTheDocument();
    const code = screen.getByRole('textbox', { name: 'Authenticator code' });
    await waitFor(() => expect(code).toHaveFocus());
    expect(code).toHaveValue('');
    await user.keyboard('607072');
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(3));
    expect(loginMock).toHaveBeenLastCalledWith(expect.objectContaining({ twoFactorCode: '607072' }));
  });

  it.each(['TooManyAuthAttemptsException', 'network failure'])(
    'keeps the code after %s without sending a request for each digit typed over it',
    async (message) => {
      loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired')).mockRejectedValueOnce(apiFailure(message));
      const user = userEvent.setup();
      renderLogin();
      await submitCredentials(user);
      await user.keyboard('012345');
      await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
      const code = screen.getByRole('textbox', { name: 'Authenticator code' });
      await waitFor(() => expect(code).toHaveFocus());
      expect(code).toHaveValue('012345');
      // A browser keeps the last slot of a full field selected; jsdom needs that selection set by hand.
      for (const digit of '607072') {
        await user.type(code, digit, { initialSelectionStart: 5, initialSelectionEnd: 6 });
      }
      expect(code).toHaveValue('012342');
      expect(loginMock).toHaveBeenCalledTimes(2);
    },
  );

  it('shows only the code entry and a way back in the two-factor step', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired'));
    const user = userEvent.setup();
    render(<LoginForm alternatives={<p>other ways</p>} signup={<SignupOffer />} />, { wrapper: TestWrapper });
    await submitCredentials(user);

    await screen.findByRole('textbox', { name: 'Authenticator code' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Enter your code');
    expect(screen.getByText('alice@example.com')).toBeVisible();
    expect(screen.getByLabelText('Email or username')).not.toBeVisible();
    expect(screen.getByLabelText('Password')).not.toBeVisible();
    expect(screen.getByText('other ways')).not.toBeVisible();
    expect(screen.queryByRole('link', { name: 'Forgot password?' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Create an account' })).toBeNull();
    // The fields stay in the form for password managers.
    expect(screen.getByLabelText('Password')).toHaveValue(' password ');
  });

  it('clears the previous code and error when credentials change', async () => {
    loginMock
      .mockRejectedValueOnce(apiFailure('TwoFactorRequired'))
      .mockRejectedValueOnce(apiFailure('TwoFactorInvalidCode'))
      .mockRejectedValueOnce(apiFailure('TwoFactorRequired'));
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.paste('012345');
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Server Error')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.queryByRole('textbox', { name: 'Authenticator code' })).not.toBeInTheDocument();
    const identifier = screen.getByLabelText('Email or username');
    expect(identifier).toHaveFocus();
    expect(identifier).not.toHaveAttribute('readonly');
    expect(screen.queryByText('Server Error')).not.toBeInTheDocument();
    await user.clear(identifier);
    await user.type(identifier, 'bob');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(loginMock).toHaveBeenLastCalledWith({ username: 'bob', password: ' password ', tokenLocation: 'cookie' });
    expect(screen.getByRole('textbox', { name: 'Authenticator code' })).toHaveValue('');
  });

  it.each([
    'TooManyAuthAttemptsException',
    'network failure',
    'UnkownUserOrPasswordException',
    'UserEmailNotVerifiedException',
    'LOCAL_LOGIN_FOR_SSO_FORBIDDEN',
  ])('handles %s during the code step', async (message) => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired')).mockRejectedValueOnce(apiFailure(message));
    const user = userEvent.setup();
    renderLogin();
    await submitCredentials(user);
    await user.paste('012345');
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
    if (
      ['UnkownUserOrPasswordException', 'UserEmailNotVerifiedException', 'LOCAL_LOGIN_FOR_SSO_FORBIDDEN'].includes(
        message,
      )
    ) {
      expect(screen.queryByRole('textbox', { name: 'Authenticator code' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Email or username')).not.toHaveAttribute('readonly');
      expect(screen.getByLabelText('Password')).not.toHaveAttribute('readonly');
      await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus());
      loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired'));
      await user.click(screen.getByRole('button', { name: 'Sign in' }));
      expect(loginMock).toHaveBeenLastCalledWith({
        username: 'alice@example.com',
        password: ' password ',
        tokenLocation: 'cookie',
      });
      expect(screen.getByRole('textbox', { name: 'Authenticator code' })).toHaveValue('');
    } else expect(screen.getByRole('textbox', { name: 'Authenticator code' })).toBeInTheDocument();
  });

  it.each([
    ['en', 'Sign in', 'Verify code', 'Authenticator code'],
    ['de', 'Anmelden', 'Code bestätigen', 'Authenticator-Code'],
  ] as const)(
    'keeps the authenticator action visibly named while pending in %s',
    async (language, signIn, verifyCode, codeLabel) => {
      locale.current = language;
      let finish: (() => void) | undefined;
      loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired')).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const user = userEvent.setup();
      renderLogin();
      await user.type(screen.getByLabelText(labels[language].username), 'alice@example.com');
      await user.type(screen.getByLabelText(labels[language].password), 'password');
      await user.click(screen.getByRole('button', { name: signIn }));
      await screen.findByRole('textbox', { name: codeLabel });
      await user.paste('012345');
      await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
      const button = screen.getByRole('button', { name: verifyCode });
      expect(button).toBeDisabled();
      expect(button).toHaveTextContent(verifyCode);
      await act(async () => finish?.());
    },
  );

  it('blocks incomplete-code Enter and duplicate requests, including switching while pending', async () => {
    let finish: (() => void) | undefined;
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired')).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    const { container } = renderLogin();
    await submitCredentials(user);
    await user.paste('012');
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    expect(loginMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Verify code' })).toBeDisabled();
    await user.paste('345');
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeDisabled();
    expect(screen.getByLabelText('Password')).toBeDisabled();
    await act(async () => finish?.());
  });
  describe('unverified email error card', () => {
    const unverified = () => {
      const apiError = new Error('Forbidden') as Error & { body: Record<string, unknown> };
      apiError.body = { message: 'UserEmailNotVerifiedException' };
      loginError = apiError;
    };

    it('is an alert above the sign-in button that contains the resend and change actions', () => {
      unverified();
      renderLogin();

      const message = screen.getByRole('alert');
      const card = message.closest('[data-cy="login-form-error-alert"]') as HTMLElement;
      const signIn = screen.getByRole('button', { name: 'Sign in' });
      expect(message).toHaveTextContent('Email not verified');
      expect(message).toHaveTextContent(en.emailNotVerified.description);
      expect(card.compareDocumentPosition(signIn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Notices sit between the heading and the fields.
      expect(
        card.compareDocumentPosition(screen.getByLabelText(labels.en.password)) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(card).toContainElement(screen.getByTestId('resend-verification-section'));
      expect(card).toContainElement(screen.getByRole('button', { name: 'Change email address' }));
      // One live region: the actions and their own notices sit outside the announced message.
      expect(message).not.toContainElement(screen.getByTestId('resend-verification-section'));
    });

    it('announces other login errors above the sign-in button too', () => {
      const apiError = new Error('Unauthorized') as Error & { body: Record<string, unknown> };
      apiError.body = { message: 'UnkownUserOrPasswordException' };
      loginError = apiError;
      renderLogin();

      expect(screen.getByRole('alert').closest('[data-cy="login-form-error-alert"]')).toBeInTheDocument();
    });

    it('changes the address with the submitted credentials', async () => {
      const user = userEvent.setup();
      renderLogin();
      await user.type(screen.getByLabelText(labels.en.username), 'jane');
      await user.type(screen.getByLabelText(labels.en.password), 'secret-password');
      loginMock.mockRejectedValue(
        Object.assign(new Error('Forbidden'), { body: { message: 'UserEmailNotVerifiedException' } }),
      );
      await user.click(screen.getByRole('button', { name: 'Sign in' }));

      await user.click(await screen.findByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), 'new@example.org');
      await user.click(screen.getByRole('button', { name: 'Send activation link' }));

      expect(changeMutateMock).toHaveBeenCalledWith({
        body: { identifier: 'jane', password: 'secret-password', newEmail: 'new@example.org' },
      });
      act(() => changeOnSuccess?.());
      expect(screen.getAllByRole('status').at(-1)).toHaveTextContent('new@example.org');
      expect(screen.getByRole('button', { name: 'Change email address' })).toHaveFocus();
      expect(window.sessionStorage.length).toBe(0);
      // Nothing of the credentials is stored, only whether sign-up is offered.
      expect(window.localStorage.length).toBe(1);
      expect(window.localStorage.getItem('attraccess.localSignup')).toBe('on');
    });

    it('proves the account with the submitted password even after the field was edited', async () => {
      const user = userEvent.setup();
      renderLogin();
      await user.type(screen.getByLabelText(labels.en.username), 'jane');
      await user.type(screen.getByLabelText(labels.en.password), 'secret-password');
      loginMock.mockRejectedValue(
        Object.assign(new Error('Forbidden'), { body: { message: 'UserEmailNotVerifiedException' } }),
      );
      await user.click(screen.getByRole('button', { name: 'Sign in' }));
      await user.clear(await screen.findByLabelText(labels.en.password));
      await user.type(screen.getByLabelText(labels.en.password), 'sec');

      await user.click(screen.getByRole('button', { name: 'Change email address' }));
      await user.type(screen.getByLabelText('New email address'), 'new@example.org');
      await user.click(screen.getByRole('button', { name: 'Send activation link' }));

      expect(changeMutateMock).toHaveBeenCalledWith({
        body: { identifier: 'jane', password: 'secret-password', newEmail: 'new@example.org' },
      });
    });

    it.each([
      ['an email address', 'jane@example.org', 'new@example.org'],
      ['a username', 'jane', 'jane'],
    ])(
      'keeps the sign-in identifier usable after the address changed when it is %s',
      async (_kind, typed, expected) => {
        const user = userEvent.setup();
        renderLogin();
        await user.type(screen.getByLabelText(labels.en.username), typed);
        await user.type(screen.getByLabelText(labels.en.password), 'secret-password');
        loginMock.mockRejectedValue(
          Object.assign(new Error('Forbidden'), { body: { message: 'UserEmailNotVerifiedException' } }),
        );
        await user.click(screen.getByRole('button', { name: 'Sign in' }));

        await user.click(await screen.findByRole('button', { name: 'Change email address' }));
        await user.type(screen.getByLabelText('New email address'), 'new@example.org');
        await user.click(screen.getByRole('button', { name: 'Send activation link' }));
        act(() => changeOnSuccess?.());

        expect(screen.getByLabelText(labels.en.username)).toHaveValue(expected);
        await user.click(screen.getByRole('button', { name: 'Resend verification email' }));
        expect(resendMutateMock).toHaveBeenLastCalledWith({ body: { email: 'new@example.org' } });
      },
    );
  });
});
