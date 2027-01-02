import '@testing-library/jest-dom/vitest';
import React from 'react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { onlineManager, QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { Providers } from '@attraccess/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VerifyEmail } from './index';
import { refusal } from '../../test-utils/linkPage';
import en from './en.json';
import de from './de.json';

const api = vi.hoisted(() => ({ verify: vi.fn(), resend: vi.fn(), signedIn: false }));

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: api.signedIn }) }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useVerifyEmail: (_key: unknown, options: object) => useMutation({ mutationFn: api.verify, ...options }),
  useResendVerificationEmail: (_key: unknown, options: object) => useMutation({ mutationFn: api.resend, ...options }),
}));

const DEAD = 'This link no longer works';
const SETUP_KEY = ['GetFirstTimeSetupStatus'];

/** Stands for the sign-in page, which redirects to the setup wizard on the setup status it finds. */
function SignInPage() {
  const { data } = useQuery({
    queryKey: SETUP_KEY,
    queryFn: () => new Promise<{ available: boolean }>(() => undefined),
    staleTime: Infinity,
  });
  return <h1>{data?.available ? 'setup wizard' : 'sign-in page'}</h1>;
}

function open(search = 'email=alex%40example.test&token=secret') {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  queryClient.setQueryData(SETUP_KEY, { available: true });
  render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/verify-email?${search}`]}>
          <Providers>
            <Routes>
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route path="/" element={<SignInPage />} />
            </Routes>
          </Providers>
        </MemoryRouter>
      </QueryClientProvider>
    </React.StrictMode>,
  );
}

const heading = () => screen.getAllByRole('heading', { level: 1 }).map((h1) => h1.textContent);

beforeEach(() => {
  api.verify.mockReset().mockResolvedValue({ message: 'ok' });
  api.resend.mockReset().mockResolvedValue({ message: 'OK' });
  api.signedIn = false;
});

afterEach(() => {
  useTranslationState.getState().setLanguage('en');
  onlineManager.setOnline(true);
  cleanup();
});

describe('VerifyEmail', () => {
  it('confirms once on opening and leads to the sign-in page, not to a cached setup wizard', async () => {
    open();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Go to sign in' }));

    expect(screen.getByRole('heading', { name: 'sign-in page' })).toBeInTheDocument();
    expect(api.verify).toHaveBeenCalledTimes(1);
    expect(api.verify.mock.calls[0][0]).toEqual({ body: { token: 'secret', email: 'alex@example.test' } });
  });

  it('leads to the sign-in page also when the answer to the confirmation got lost', async () => {
    api.verify.mockRejectedValue(new TypeError('Failed to fetch'));
    open();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Go to sign in' }));

    expect(screen.getByRole('heading', { name: 'sign-in page' })).toBeInTheDocument();
  });

  it.each(['UserEmailInvalidVerificationTokenException', 'UserEmailVerificationTokenExpiredException'])(
    'shows the common display without a retry after %s',
    async (message) => {
      api.verify.mockRejectedValue(refusal(401, message));
      open();

      expect(await screen.findByText(en.deadLink.advice)).toBeInTheDocument();
      expect(heading()).toEqual([DEAD]);
      expect(screen.getByRole('button', { name: 'Go to sign in' })).toBeInTheDocument();
      expect(screen.getByLabelText(en.resend.emailLabel)).toHaveValue('alex@example.test');
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/verification failed/i);

      await userEvent.setup().click(screen.getByRole('button', { name: en.resend.button }));
      expect(await screen.findByRole('status')).toHaveTextContent(en.resend.successMessage);
      expect(api.resend.mock.calls[0][0]).toEqual({ body: { email: 'alex@example.test' } });
    },
  );

  it.each(['', 'email=alex%40example.test', 'token=secret'])(
    'shows the incomplete link "%s" without a request',
    (search) => {
      open(search);

      expect(heading()).toEqual([DEAD]);
      expect(api.verify).not.toHaveBeenCalled();
    },
  );

  it('only sends a new link to a valid address, and shows a failed request beside the field', async () => {
    api.resend.mockRejectedValue(refusal(429, 'TooManyAuthAttempts', { retryAfterSeconds: 42 }));
    open('');
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: en.resend.button });
    expect(button).toBeDisabled();

    await user.type(screen.getByLabelText(en.resend.emailLabel), ' alex@example.test ');
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent('wait 42 seconds');
    expect(api.resend.mock.calls[0][0]).toEqual({ body: { email: 'alex@example.test' } });
    expect(heading()).toEqual([DEAD]);
  });

  it.each([
    ['a network error', new TypeError('Failed to fetch'), /server could not be reached/],
    ['a server error', refusal(500, 'Internal'), /server could not be reached/],
    ['the rate limit', refusal(429, 'TooManyAuthAttempts', { retryAfterSeconds: 42 }), /wait 42 seconds/],
    ['a refused website', refusal(403, 'This website is not approved to make changes'), /at its usual address/],
  ])('offers to try the same link again after %s', async (_case, error, message) => {
    api.verify.mockRejectedValueOnce(error);
    open();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(heading()).toEqual([en.title]);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(en.success.message)).toBeInTheDocument();
    expect(api.verify).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['email that is not set up', refusal(400, 'MailNotConfiguredException'), /email is not set up here/],
    ['a wait of over a minute', refusal(429, 'TooManyAuthAttempts', { retryAfterSeconds: 90 }), /wait 2 minutes/],
  ])('explains a new link refused for %s', async (_case, error, message) => {
    api.resend.mockRejectedValue(error);
    open('');

    await userEvent.setup().type(screen.getByLabelText(en.resend.emailLabel), 'alex@example.test{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/was not accepted/);
  });

  it('sends the new link on Enter, once, and moves the focus to the answer', async () => {
    open('');
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(en.resend.emailLabel), 'alex@example.test{Enter}{Enter}');

    const answer = await screen.findByRole('status');
    expect(api.resend).toHaveBeenCalledTimes(1);
    expect(answer.parentElement).toHaveFocus();
  });

  it('sends one request when the form is submitted twice before the next render', async () => {
    api.resend.mockReturnValue(new Promise(() => undefined));
    api.verify.mockRejectedValue(refusal(401, 'UserEmailInvalidVerificationTokenException'));
    open();
    const form = (await screen.findByLabelText(en.resend.emailLabel)).closest('form') as HTMLFormElement;

    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(api.resend).toHaveBeenCalled());
    expect(api.resend).toHaveBeenCalledTimes(1);
  });

  it('sends nothing to a cut-off address from the link until it is corrected', async () => {
    open('email=alex%40exam');
    const user = userEvent.setup();
    const field = screen.getByLabelText(en.resend.emailLabel);
    expect(field).toHaveValue('alex@exam');
    expect(screen.getByRole('button', { name: en.resend.button })).toBeDisabled();

    await user.type(field, '{Enter}');
    expect(api.resend).not.toHaveBeenCalled();

    await user.type(field, 'ple.test{Enter}');
    expect(api.resend.mock.calls[0][0]).toEqual({ body: { email: 'alex@example.test' } });
  });

  it('takes the failure away when the address is edited', async () => {
    api.resend.mockRejectedValue(refusal(500, 'Internal'));
    open('email=alex%40example.test');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(en.resend.emailLabel), '{Enter}');
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await user.type(screen.getByLabelText(en.resend.emailLabel), 'x');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not blame the server for an address it refuses', async () => {
    api.resend.mockRejectedValue(refusal(400, 'email must be an email'));
    open('');

    await userEvent.setup().type(screen.getByLabelText(en.resend.emailLabel), 'a@b.c{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent(/was not accepted/);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/could not be reached/);
  });

  it('names no waiting time when a 429 comes without one', async () => {
    api.verify.mockRejectedValue(refusal(429, 'Too Many Requests'));
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('Please wait a moment before trying again.');
  });

  it('tries while offline instead of spinning until the browser is back', async () => {
    onlineManager.setOnline(false);
    api.verify.mockRejectedValue(new TypeError('Failed to fetch'));
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent(/server could not be reached/);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('does not tell a signed-in visitor to sign in', async () => {
    api.signedIn = true;
    open();

    expect(await screen.findByText(en.success.messageSignedIn)).toBeInTheDocument();
    expect(screen.queryByText(en.success.message)).not.toBeInTheDocument();
  });

  it('speaks German', async () => {
    useTranslationState.getState().setLanguage('de');
    open();

    expect(await screen.findByText(de.success.message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zur Anmeldung' })).toBeInTheDocument();
  });
});
