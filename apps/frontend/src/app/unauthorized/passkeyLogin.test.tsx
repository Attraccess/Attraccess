import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PasskeyLogin } from './passkeyLogin';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TestWrapper } from '../../test-utils/wrappers';

const startAuthentication = vi.fn();
const createSessionWithPasskey = vi.fn();

// Resolves dotted keys against the translations the component actually passes in, so the test
// runs the real getTranslationKeyForApiError against the real api-errors JSON.
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: ({ en }: { en: Record<string, unknown> }) => {
      const lookup = (key: string) =>
        key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);

      return {
        t: (key: string, vars?: Record<string, unknown>) => {
          const text = lookup(key);
          if (typeof text !== 'string') return key;
          return text.replace(/{{(\w+)}}/g, (_match, name: string) => String(vars?.[name]));
        },
        tExists: (key: string) => lookup(key) !== undefined,
      };
    },
  }))()),
}));

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  startAuthentication: (...args: unknown[]) => startAuthentication(...args),
}));

function apiError(message: string, body: object = {}): Error {
  return Object.assign(new Error(message), { body: { message, ...body } });
}

vi.mock('@attraccess/react-query-client', () => ({
  ApiError: class ApiError extends Error {},
  UseGetCurrentKeyFn: () => ['currentUser'],
  getPasskeyAuthenticationOptions: () => Promise.resolve({ data: { options: { challenge: 'c' } } }),
  createSessionWithPasskey: async (...args: unknown[]) => ({ data: await createSessionWithPasskey(...args) }),
}));

async function clickSignIn() {
  render(<PasskeyLogin />, { wrapper: TestWrapper });
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));
}

function errorAlert(): HTMLElement | null {
  return document.querySelector('[data-cy="passkey-login-error-alert"]');
}

describe('PasskeyLogin – error reporting', () => {
  beforeEach(() => {
    startAuthentication.mockReset().mockResolvedValue({ id: 'cred-1', response: {} });
    createSessionWithPasskey.mockReset();
  });

  it('explains that the email is unverified instead of blaming the passkey', async () => {
    createSessionWithPasskey.mockRejectedValue(apiError('UserEmailNotVerifiedException'));

    await clickSignIn();

    await waitFor(() => expect(errorAlert()).toHaveTextContent('Email not verified'));
    expect(errorAlert()).not.toHaveTextContent('Passkey sign in failed');
    // Nothing is rendered below the passkey button, so the copy must not send the user there.
    expect(errorAlert()).not.toHaveTextContent('below');
    expect(errorAlert()).toHaveTextContent('sign in with your password to request a new one');
  });

  it('says that the account is disabled', async () => {
    createSessionWithPasskey.mockRejectedValue(apiError('UserDisabledException'));

    await clickSignIn();

    await waitFor(() => expect(errorAlert()).toHaveTextContent('Account disabled'));
    expect(errorAlert()).toHaveTextContent('Contact an administrator');
  });

  it('says how long to wait after too many attempts', async () => {
    createSessionWithPasskey.mockRejectedValue(apiError('TooManyAuthAttempts', { retryAfterSeconds: 90 }));

    await clickSignIn();

    expect(await screen.findByRole('alert')).toHaveTextContent('Please wait 2 minutes before trying again.');
  });

  it('says that the server could not be reached', async () => {
    createSessionWithPasskey.mockRejectedValue(new TypeError('Failed to fetch'));

    await clickSignIn();

    expect(await screen.findByRole('alert')).toHaveTextContent('The server could not be reached.');
  });

  it('falls back to the passkey wording for a failure the server does not name', async () => {
    createSessionWithPasskey.mockRejectedValue(apiError('PasskeyUnknownCredential'));

    await clickSignIn();

    await waitFor(() => expect(errorAlert()).toHaveTextContent('Passkey sign in failed'));
  });

  it('stays silent when the user dismisses the system prompt', async () => {
    const dismissed = new Error('dismissed');
    dismissed.name = 'NotAllowedError';
    startAuthentication.mockRejectedValue(dismissed);

    await clickSignIn();

    await waitFor(() => expect(startAuthentication).toHaveBeenCalled());
    expect(errorAlert()).toBeNull();
  });
});

it('reactivates identity queries after a successful passkey login following logout', async () => {
  startAuthentication.mockResolvedValue({ id: 'cred-1', response: {} });
  createSessionWithPasskey.mockResolvedValue({});
  const client = new QueryClient();
  client.setQueryData(['auth-logout-status'], 'ended');
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockImplementation(async () => {
    expect(client.getQueryData(['auth-logout-status'])).toBe('idle');
  });
  render(
    <QueryClientProvider client={client}>
      <PasskeyLogin />
    </QueryClientProvider>,
    { wrapper: TestWrapper },
  );
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));
  await waitFor(() => expect(invalidate).toHaveBeenCalled());
  expect(client.getQueryData(['auth-logout-status'])).toBe('idle');
  expect(errorAlert()).toBeNull();
  client.clear();
});
