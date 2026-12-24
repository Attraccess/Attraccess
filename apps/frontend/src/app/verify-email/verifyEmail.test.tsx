import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VerifyEmail } from './index';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { ToastProvider } from '../../components/toastProvider';
import { Providers } from '@attraccess/ui';
import en from './en.json';
import de from './de.json';
import { viewportHeightClasses } from '../../test-utils/helpers';

const verifyMutateMock = vi.fn();
const resendMutateMock = vi.fn();
const locale = vi.hoisted(() => ({ current: 'en' }));
const pending = vi.hoisted(() => ({ verify: false, resend: false }));
const mutationMode = vi.hoisted(() => ({ reactive: false }));
let verifyOnError: ((error: unknown) => void) | undefined;
let verifyOnSuccess: (() => void) | undefined;
let resendOnSuccess: (() => void) | undefined;
let resendOnError: ((error: unknown) => void) | undefined;

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (async () => {
    const actual = await vi.importActual<typeof import('@attraccess/plugins-frontend-ui')>(
      '@attraccess/plugins-frontend-ui',
    );
    return {
      ...actual,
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
        const t = (key: string, data: Record<string, unknown> = {}) =>
          String(lookup(key) ?? key).replace(/{{(\w+)}}/g, (_match, name: string) => String(data[name]));
        const tExists = (key: string) => lookup(key) !== undefined;
        return { t, tExists };
      },
    };
  })()),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useVerifyEmail: (_mutationKey: unknown, options: { onSuccess?: () => void; onError?: (e: unknown) => void }) => {
    verifyOnSuccess = options?.onSuccess;
    verifyOnError = options?.onError;
    const mutation = useMutation({
      mutationFn: async (variables: { requestBody: { token: string; email: string } }) => verifyMutateMock(variables),
      ...options,
    });
    return mutationMode.reactive ? mutation : { mutate: verifyMutateMock, isPending: pending.verify };
  },
  useResendVerificationEmail: (
    _mutationKey: unknown,
    options: { onSuccess?: () => void; onError?: (e: unknown) => void },
  ) => {
    resendOnSuccess = options?.onSuccess;
    resendOnError = options?.onError;
    return { mutate: resendMutateMock, isPending: pending.resend };
  },
  useGetCurrentKey: 'useGetCurrentKey',
  ApiError: class ApiError extends Error {},
}));

function renderWithRoute(initialEntry: string, strict = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const content = (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Providers>
          <ToastProvider>
            <Routes>
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route path="/" element={<h1>Sign-in destination</h1>} />
            </Routes>
          </ToastProvider>
        </Providers>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(strict ? <React.StrictMode>{content}</React.StrictMode> : content);
}

describe('VerifyEmail', () => {
  beforeEach(() => {
    mutationMode.reactive = false;
    verifyMutateMock.mockReset();
    resendMutateMock.mockReset();
    verifyOnError = undefined;
    verifyOnSuccess = undefined;
    resendOnSuccess = undefined;
    locale.current = 'en';
    pending.verify = false;
    pending.resend = false;
  });

  it('keeps explicit retry available after a failed initial verification in StrictMode', async () => {
    mutationMode.reactive = true;
    verifyMutateMock.mockRejectedValue(new Error('expired'));
    const user = userEvent.setup();
    renderWithRoute('/verify-email?email=test%40example.com&token=expired', true);

    const retry = await screen.findByRole('button', { name: 'Verify email again' });
    await waitFor(() => expect(retry).toBeEnabled());
    expect(verifyMutateMock).toHaveBeenCalledTimes(1);

    await user.click(retry);
    await waitFor(() => expect(retry).toBeEnabled());
    expect(verifyMutateMock).toHaveBeenCalledTimes(2);
    expect(verifyMutateMock).toHaveBeenLastCalledWith({ body: { token: 'expired', email: 'test@example.com' } });
  });

  it('calls verifyEmail mutation with token and email from URL params', async () => {
    renderWithRoute('/verify-email?email=test%40example.com&token=abc123');

    await waitFor(() =>
      expect(verifyMutateMock).toHaveBeenCalledWith({ body: { token: 'abc123', email: 'test@example.com' } }),
    );
  });

  it('shows success card after successful verification', async () => {
    renderWithRoute('/verify-email?email=test%40example.com&token=abc123');
    act(() => verifyOnSuccess?.());

    await waitFor(() => {
      expect(screen.getByText(en.success.title)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Go to sign in' })).toBeInTheDocument();
    });
  });

  it('renders the success state without a viewport-height wrapper so the page can scroll', async () => {
    const { container } = renderWithRoute('/verify-email?email=test%40example.com&token=abc123');
    act(() => verifyOnSuccess?.());

    await screen.findByRole('button', { name: 'Go to sign in' });
    expect(viewportHeightClasses(container)).toEqual([]);
  });

  it('renders the error state without a viewport-height wrapper so the page can scroll', async () => {
    const { container } = renderWithRoute('/verify-email?email=test%40example.com&token=expired');
    act(() => verifyOnError?.(new Error('expired')));

    await screen.findByText(en.error.title);
    expect(viewportHeightClasses(container)).toEqual([]);
  });

  it('shows error card and resend form when verification fails', async () => {
    renderWithRoute('/verify-email?email=test%40example.com&token=expired');
    act(() => verifyOnError?.(new Error('expired')));

    await waitFor(() => {
      expect(screen.getByText(en.error.title)).toBeInTheDocument();
      expect(screen.getByText(en.resend.prompt)).toBeInTheDocument();
      expect(screen.getByTestId('resend-email-input')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeInTheDocument();
    });
  });

  it('does not automatically repeat a failed verification and retries only on button press', async () => {
    const user = userEvent.setup();
    renderWithRoute('/verify-email?email=test%40example.com&token=expired');
    await waitFor(() => expect(verifyMutateMock).toHaveBeenCalledTimes(1));

    act(() => verifyOnError?.(new Error('expired')));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Verify email again' })).toBeEnabled();
    });
    expect(verifyMutateMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Verify email again' }));
    expect(verifyMutateMock).toHaveBeenCalledTimes(2);
    expect(verifyMutateMock).toHaveBeenLastCalledWith({ body: { token: 'expired', email: 'test@example.com' } });
  });

  it('shows the German success action after successful verification', async () => {
    locale.current = 'de';
    renderWithRoute('/verify-email?email=test%40example.com&token=abc123');
    act(() => verifyOnSuccess?.());

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Zur Anmeldung' })).toBeInTheDocument();
    });
  });

  it.each([
    ['en', 'Go to sign in', 'Back to sign in'],
    ['de', 'Zur Anmeldung', 'Zurück zur Anmeldung'],
  ] as const)(
    'navigates from %s verification success and failure to sign in',
    async (language, successLabel, errorLabel) => {
      locale.current = language;
      const user = userEvent.setup();
      const successView = renderWithRoute('/verify-email?email=test%40example.com&token=abc123');
      act(() => verifyOnSuccess?.());
      await user.click(await screen.findByRole('button', { name: successLabel }));
      expect(screen.getByRole('heading', { name: 'Sign-in destination' })).toBeInTheDocument();
      successView.unmount();

      renderWithRoute('/verify-email?email=test%40example.com&token=expired');
      act(() => verifyOnError?.(new Error('expired')));
      await user.click(await screen.findByRole('button', { name: errorLabel }));
      expect(screen.getByRole('heading', { name: 'Sign-in destination' })).toBeInTheDocument();
    },
  );

  it('pre-fills email from URL in the resend input', async () => {
    renderWithRoute('/verify-email?email=prefilled%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByLabelText(en.resend.emailLabel)).toHaveValue('prefilled@example.com');
    });
  });

  it('calls resend mutation when resend button is clicked', async () => {
    const user = userEvent.setup();
    renderWithRoute('/verify-email?email=test%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByTestId('resend-verification-button')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('resend-verification-button'));

    expect(resendMutateMock).toHaveBeenCalledWith({ body: { email: 'test@example.com' } });
  });

  it.each([
    ['en', 'Link requested', 'If an account with that email exists'],
    ['de', 'Link angefordert', 'Wenn ein Konto mit dieser E-Mail-Adresse existiert'],
  ] as const)('answers a resend neutrally in %s', async (language, title, message) => {
    locale.current = language;
    const user = userEvent.setup();
    renderWithRoute('/verify-email?email=test%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByTestId('resend-verification-button')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('resend-verification-button'));
    act(() => resendOnSuccess?.());

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(title);
      expect(screen.getByRole('status')).toHaveTextContent(message);
    });
  });

  it.each([
    ['en', 'Too many attempts. Please wait 42 seconds before trying again.'],
    ['de', 'Zu viele Versuche. Bitte warten Sie 42 Sekunden, bevor Sie es erneut versuchen.'],
  ] as const)('translates the rate limit of a resend in %s', async (language, message) => {
    locale.current = language;
    renderWithRoute('/verify-email');
    await screen.findByTestId('resend-verification-button');

    const error = Object.assign(new Error('x'), { body: { message: 'TooManyAuthAttempts', retryAfterSeconds: 42 } });
    act(() => resendOnError?.(error));

    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it('does not call verifyEmail when URL has no params', () => {
    renderWithRoute('/verify-email');

    expect(verifyMutateMock).not.toHaveBeenCalled();
  });

  it.each(['/verify-email', '/verify-email?email=test%40example.com', '/verify-email?token=abc'])(
    'shows the invalid-link error instead of loading forever for %s',
    async (url) => {
      renderWithRoute(url);

      await waitFor(() => {
        expect(screen.getByText(en.apiErrors.invalidLink)).toBeInTheDocument();
      });
      expect(verifyMutateMock).not.toHaveBeenCalled();
    },
  );

  it('offers no verify retry for an incomplete link and shows a failed resend error next to it', async () => {
    const user = userEvent.setup();
    renderWithRoute('/verify-email');

    await waitFor(() => {
      expect(screen.getByText(en.apiErrors.invalidLink)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Verify email again' })).toBeNull();

    act(() => resendOnError?.(new Error('down')));
    expect(screen.getByText(en.apiErrors.unexpectedError)).toBeInTheDocument();
    expect(screen.getByText(en.apiErrors.invalidLink)).toBeInTheDocument();

    await user.type(screen.getByTestId('resend-email-input'), 'a');
    expect(screen.queryByText(en.apiErrors.unexpectedError)).toBeNull();

    act(() => resendOnSuccess?.());
    expect(screen.getByText(en.resend.successTitle)).toBeInTheDocument();
    expect(screen.queryByText(en.apiErrors.unexpectedError)).toBeNull();
  });

  it('shows Try Again and Back to sign in buttons on error', async () => {
    renderWithRoute('/verify-email?email=test%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Verify email again' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeInTheDocument();
    });
  });

  it('renders German verification and resend controls with descriptive names', async () => {
    locale.current = 'de';
    renderWithRoute('/verify-email?email=test%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'E-Mail erneut verifizieren' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Zurück zur Anmeldung' })).toBeInTheDocument();
      expect(screen.getByLabelText(de.resend.emailLabel)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Verifizierungsmail erneut senden' })).toBeInTheDocument();
    });
  });

  it('allows editing the prefilled resend address and gates invalid input', async () => {
    const user = userEvent.setup();
    renderWithRoute('/verify-email?email=test%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));
    const input = await screen.findByLabelText(en.resend.emailLabel);
    const resend = screen.getByRole('button', { name: 'Resend verification email' });

    await user.clear(input);
    expect(input).toHaveValue('');
    expect(resend).toBeDisabled();
    await user.type(input, 'invalid');
    expect(input).toHaveValue('invalid');
    expect(resend).toBeDisabled();
    await user.clear(input);
    await user.type(input, 'replacement@example.com');
    await user.click(resend);
    expect(resendMutateMock).toHaveBeenCalledWith({ body: { email: 'replacement@example.com' } });
  });

  it('disables resend button when email format is invalid', async () => {
    renderWithRoute('/verify-email?email=not-an-email&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByTestId('resend-verification-button')).toBeInTheDocument();
    });

    expect(screen.getByTestId('resend-verification-button')).toBeDisabled();
  });

  it('trims surrounding whitespace before submitting the resend request', async () => {
    const user = userEvent.setup();
    renderWithRoute('/verify-email?email=%20%20spaced%40example.com%20%20&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByTestId('resend-verification-button')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('resend-verification-button'));

    expect(resendMutateMock).toHaveBeenCalledWith({ body: { email: 'spaced@example.com' } });
  });

  it('hides resend form and shows success alert after resend succeeds (replaces form)', async () => {
    const user = userEvent.setup();
    renderWithRoute('/verify-email?email=test%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    await waitFor(() => {
      expect(screen.getByTestId('resend-verification-button')).toBeInTheDocument();
    });

    expect(screen.queryByTestId('resend-success-alert')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('resend-verification-button'));
    act(() => resendOnSuccess?.());

    await waitFor(() => {
      expect(screen.getByTestId('resend-success-alert')).toBeInTheDocument();
      expect(screen.queryByTestId('resend-verification-button')).not.toBeInTheDocument();
    });
  });

  it.each([
    ['en', 'Resend verification email'],
    ['de', 'Verifizierungsmail erneut senden'],
  ] as const)('keeps the %s resend action named while pending', async (language, label) => {
    locale.current = language;
    pending.resend = true;
    renderWithRoute('/verify-email?email=test%40example.com&token=bad');
    act(() => verifyOnError?.(new Error('bad')));

    const button = await screen.findByRole('button', { name: label });
    expect(button).toBeDisabled();
  });

  it.each(['en', 'de'] as const)('shows the verification pending state in %s', async (language) => {
    locale.current = language;
    pending.verify = true;
    renderWithRoute('/verify-email?email=test%40example.com&token=abc123');

    expect(await screen.findByText(language === 'en' ? 'Loading...' : 'Wird geladen…')).toBeInTheDocument();
    await waitFor(() =>
      expect(verifyMutateMock).toHaveBeenCalledWith({ body: { token: 'abc123', email: 'test@example.com' } }),
    );
  });
});
