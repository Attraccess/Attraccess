import '@testing-library/jest-dom/vitest';
import React from 'react';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { PasswordResetForm } from './passwordResetForm';
import { useSignInMemory } from '../useSignInMemory';
import { TestWrapper } from '../../../test-utils/wrappers';

const state = vi.hoisted(() => ({ locale: 'en', pending: false }));
const requestResetMock = vi.fn();
const goBackMock = vi.fn();
let resetOptions: {
  networkMode?: string;
  onSuccess: () => void;
  onError: (error: unknown) => void;
  onSettled: () => void;
};
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: (locales: Record<string, Record<string, unknown>>) => {
      const translations = locales[state.locale];
      const lookUp = (key: string) =>
        key
          .split('.')
          .reduce<unknown>(
            (value, part) =>
              value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined,
            translations,
          );
      const t = (key: string, data: Record<string, unknown> = {}) =>
        String(lookUp(key) ?? key).replace(/{{(\w+)}}/g, (_match, name: string) => String(data[name]));
      return { t, tExists: (key: string) => lookUp(key) !== undefined };
    },
  }))()),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useRequestPasswordReset: (_key: unknown, options: typeof resetOptions) => {
    resetOptions = options;
    return { mutate: requestResetMock, isPending: state.pending };
  },
}));

beforeEach(() => useSignInMemory.setState({ identifier: '' }));

describe('PasswordResetForm labels', () => {
  beforeEach(() => {
    useSignInMemory.setState({ identifier: '' });
    requestResetMock.mockReset();
    goBackMock.mockReset();
    state.locale = 'en';
    state.pending = false;
  });

  it.each(['en', 'de'] as const)('uses descriptive recovery labels in %s', async (language) => {
    state.locale = language;
    render(<PasswordResetForm onGoBack={goBackMock} />, { wrapper: TestWrapper });

    const expectedLabels =
      language === 'en'
        ? { back: 'Back to sign in', email: 'Email address', submit: 'Send password reset link' }
        : { back: 'Zurück zur Anmeldung', email: 'E-Mail-Adresse', submit: 'Passwort-Reset-Link senden' };
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      language === 'en' ? 'Forgot your password?' : 'Passwort vergessen?',
    );
    expect(screen.getByRole('button', { name: expectedLabels.back })).toBeInTheDocument();
    expect(screen.getByLabelText(expectedLabels.email)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: expectedLabels.submit })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(expectedLabels.email), 'maker@example.com');
    await user.click(screen.getByRole('button', { name: expectedLabels.submit }));
    expect(requestResetMock).toHaveBeenCalledWith({ body: { email: 'maker@example.com' } });
    await user.click(screen.getByRole('button', { name: expectedLabels.back }));
    expect(goBackMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['en', 'Send password reset link'],
    ['de', 'Passwort-Reset-Link senden'],
  ] as const)('keeps the %s recovery action named while pending', (language, submitLabel) => {
    state.locale = language;
    state.pending = true;
    render(<PasswordResetForm onGoBack={goBackMock} />, { wrapper: TestWrapper });

    const button = screen.getByRole('button', { name: submitLabel });
    expect(button).toBeDisabled();
  });

  it.each([
    ['en', 'Email address', 'Send password reset link', 'Enter a valid email address.'],
    ['de', 'E-Mail-Adresse', 'Passwort-Reset-Link senden', 'Geben Sie eine gültige E-Mail-Adresse ein.'],
  ] as const)('sends nothing before the address is valid in %s', async (language, label, submitLabel, message) => {
    state.locale = language;
    render(<PasswordResetForm onGoBack={goBackMock} />, { wrapper: TestWrapper });
    const user = userEvent.setup();
    const input = screen.getByLabelText(label);
    expect(screen.getByRole('button', { name: submitLabel })).toBeDisabled();
    expect(screen.queryByText(message)).not.toBeInTheDocument();

    await user.type(input, 'maker@{Enter}');
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(requestResetMock).not.toHaveBeenCalled();

    await user.type(input, 'example.com {Enter}{Enter}');
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(requestResetMock).toHaveBeenCalledExactlyOnceWith({ body: { email: 'maker@example.com' } });
  });

  it.each([
    ['en', /If an account with a password exists for this address/, 'Too many attempts', /wait 42 seconds/],
    ['de', /Wenn zu dieser Adresse ein Konto mit Passwort existiert/, 'Zu viele Versuche', /warten Sie 42 Sekunden/],
  ] as const)('answers neutrally and translates the rate limit in %s', async (language, success, title, wait) => {
    state.locale = language;
    useTranslationState.setState({ language });
    render(<PasswordResetForm onGoBack={goBackMock} />, { wrapper: TestWrapper });

    act(() => resetOptions.onSuccess());
    expect(screen.getByRole('status')).toHaveTextContent(success);

    act(() =>
      resetOptions.onError(
        Object.assign(new Error('x'), { body: { message: 'TooManyAuthAttempts', retryAfterSeconds: 42 } }),
      ),
    );
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(wait)).toBeInTheDocument();
  });

  it('tries while offline instead of waiting and sending the mail later', () => {
    render(<PasswordResetForm onGoBack={goBackMock} />, { wrapper: TestWrapper });
    expect(resetOptions.networkMode).toBe('always');
  });

  it('can request again after an answer, but not by holding Enter', async () => {
    render(<PasswordResetForm onGoBack={goBackMock} />, { wrapper: TestWrapper });
    const user = userEvent.setup();
    const input = screen.getByLabelText('Email address');
    await user.type(input, 'maker@example.com{Enter}');
    act(() => {
      resetOptions.onSuccess();
      resetOptions.onSettled();
    });
    expect(screen.getByRole('status')).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Enter', repeat: true });
    expect(requestResetMock).toHaveBeenCalledTimes(1);

    await user.type(input, '{Enter}');
    expect(requestResetMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows the answer only next to the address it was given for', async () => {
    render(<PasswordResetForm onGoBack={goBackMock} />, { wrapper: TestWrapper });
    const user = userEvent.setup();
    const input = screen.getByLabelText('Email address');
    await user.type(input, 'maker@example.com{Enter}');
    act(() => resetOptions.onSuccess());
    expect(screen.getByRole('status')).toBeInTheDocument();

    await user.type(input, 'x');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => resetOptions.onSuccess());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('PasswordResetForm carried address', () => {
  const field = () => screen.getByLabelText('Email address');
  const show = () => render(<PasswordResetForm />, { wrapper: TestWrapper });

  beforeEach(() => {
    state.locale = 'en';
    state.pending = false;
  });

  it('links back to sign-in when it has a page of its own', () => {
    show();

    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/');
  });

  it('starts with the address typed at sign-in and gives the corrected one back', async () => {
    useSignInMemory.setState({ identifier: 'jnae@example.org' });
    const user = userEvent.setup();
    const view = show();
    expect(field()).toHaveValue('jnae@example.org');

    await user.clear(field());
    await user.type(field(), 'jane@example.org');
    view.unmount();

    expect(useSignInMemory.getState().identifier).toBe('jane@example.org');
  });

  it('neither copies a username into the field nor loses it', async () => {
    useSignInMemory.setState({ identifier: 'jane' });
    const user = userEvent.setup();
    const view = show();
    expect(field()).toHaveValue('');

    await user.type(field(), 'jane@example.org');
    view.unmount();

    expect(useSignInMemory.getState().identifier).toBe('jane');
  });

  it('keeps the address out of storage and the link', async () => {
    const user = userEvent.setup();
    const view = show();
    await user.type(field(), 'jane@example.org');
    view.unmount();

    expect(JSON.stringify({ ...localStorage, ...sessionStorage, state: window.history.state })).not.toContain('jane@');
    expect(window.location.href).not.toContain('jane');
  });
});
