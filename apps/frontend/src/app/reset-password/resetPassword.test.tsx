import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route } from 'react-router-dom';
import { ResetPassword } from './resetPassword';
import { TestWrapper } from '../../test-utils/wrappers';
import { refusal } from '../../test-utils/linkPage';
import en from './en.json';
import de from './de.json';

const api = vi.hoisted(() => ({ check: vi.fn(), change: vi.fn(), signedIn: false }));

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: api.signedIn }) }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  checkPasswordResetToken: api.check,
  useChangePasswordViaResetToken: (_key: unknown, options: object) =>
    useMutation({ mutationFn: api.change, ...options }),
  useGetPublicPasswordPolicy: () => ({ data: undefined }),
}));

const NEW_PASSWORD = 'Correct-Hummingbird-9!plate';
const DEAD = 'This link no longer works';

let queryClient: QueryClient;
function QueryClientProbe() {
  queryClient = useQueryClient();
  return null;
}

function open(search = 'userId=7&token=secret') {
  return render(
    <TestWrapper
      initialRoute={`/reset-password?${search}`}
      routes={
        <>
          <Route
            path="/reset-password"
            element={
              <>
                <ResetPassword />
                <QueryClientProbe />
              </>
            }
          />
          <Route path="/forgot-password" element={<p>forgot password page</p>} />
          <Route path="/" element={<p>sign-in page</p>} />
        </>
      }
    />,
  );
}

async function fill(confirmation = NEW_PASSWORD) {
  const input = await screen.findByLabelText(en.inputs.password, { selector: 'input' });
  fireEvent.change(input, { target: { value: NEW_PASSWORD } });
  fireEvent.change(screen.getByLabelText(en.inputs.confirmPassword, { selector: 'input' }), {
    target: { value: confirmation },
  });
}

async function submit(confirmation?: string) {
  await fill(confirmation);
  await userEvent.setup().click(screen.getByRole('button', { name: en.submit }));
}

const heading = () => screen.getAllByRole('heading', { level: 1 }).map((h1) => h1.textContent);

beforeEach(() => {
  api.signedIn = false;
  api.check.mockReset().mockResolvedValue({ data: { status: 'usable' } });
  api.change.mockReset().mockResolvedValue({ message: 'OK' });
});

afterEach(() => {
  useTranslationState.getState().setLanguage('en');
  cleanup();
});

describe('ResetPassword', () => {
  it.each(['', 'userId=7', 'token=secret', 'userId=abc&token=secret', 'userId=0&token=secret', 'userId=1.5&token=x'])(
    'shows at once that the incomplete link "%s" does not work',
    (search) => {
      open(search);

      expect(heading()).toEqual([DEAD]);
      expect(api.check).not.toHaveBeenCalled();
    },
  );

  it('shows a dead link on opening, without a form, and leads to a new link', async () => {
    api.check.mockRejectedValue(refusal(403, 'Invalid token'));
    open();

    expect(await screen.findByText(en.deadLink.advice)).toBeInTheDocument();
    expect(heading()).toEqual([DEAD]);
    expect(screen.queryByLabelText(en.inputs.password)).not.toBeInTheDocument();
    expect(api.check).toHaveBeenCalledExactlyOnceWith({
      path: { userId: 7 },
      body: { token: 'secret' },
      throwOnError: true,
    });

    await userEvent.setup().click(screen.getByRole('button', { name: en.deadLink.requestNew }));
    expect(screen.getByText('forgot password page')).toBeInTheDocument();
  });

  it('offers a signed-in visitor the app and the account page instead of "Forgot password"', () => {
    api.signedIn = true;
    open('');

    expect(screen.getByRole('button', { name: 'Open Attraccess' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.deadLink.account })).toBeInTheDocument();
    expect(screen.getByText(en.deadLink.adviceSignedIn)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.deadLink.requestNew })).not.toBeInTheDocument();
  });

  it('shows the block after a two-factor recovery without offering a new link', async () => {
    api.check.mockResolvedValue({ data: { status: 'blockedAfterTwoFactorRecovery' } });
    open();

    expect(await screen.findByText(en.blocked.message)).toBeInTheDocument();
    expect(heading()).toEqual([en.blocked.title]);
    expect(screen.queryByRole('button', { name: en.deadLink.requestNew })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to sign in' })).toBeInTheDocument();
  });

  it.each([
    ['too many attempts', refusal(429, 'TooManyAuthAttempts', { retryAfterSeconds: 42 }), /wait 42 seconds/],
    ['a network error', new TypeError('Failed to fetch'), /server could not be reached/],
    ['a server error', refusal(500, 'Internal'), /server could not be reached/],
    ['a refused website', refusal(403, 'This website is not approved to make changes'), /at its usual address/],
    ['a refusal by a firewall', refusal(403, 'Forbidden'), /was not accepted/],
  ])('keeps the link usable after %s and tries again', async (_case, error, message) => {
    api.check.mockRejectedValueOnce(error);
    open();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(DEAD)).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: en.submit })).toBeInTheDocument();
  });

  it('says that the password was changed', async () => {
    open();
    await submit();

    await waitFor(() => expect(heading()).toEqual([en.success.title]));
    expect(api.change.mock.calls[0][0]).toEqual({
      path: { userId: 7 },
      body: { token: 'secret', password: NEW_PASSWORD },
    });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Go to sign in' }));
    expect(screen.getByText('sign-in page')).toBeInTheDocument();
  });

  it('does not ask about the used-up link again when the ended session drops the answers', async () => {
    open();
    await submit();
    await waitFor(() => expect(heading()).toEqual([en.success.title]));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();

    await act(() => queryClient.resetQueries());

    expect(api.check).toHaveBeenCalledTimes(1);
  });

  it('asks again on "Try again" only, not when everything is refetched', async () => {
    open();
    await screen.findByRole('button', { name: en.submit });
    api.check.mockRejectedValue(new TypeError('Failed to fetch'));

    await act(() => queryClient.invalidateQueries());

    expect(api.check).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: en.submit })).toBeInTheDocument();
  });

  it.each([
    ['dead link', refusal(403, 'Invalid token'), DEAD],
    ['problem', new TypeError('Failed to fetch'), en.title],
  ])('keeps showing a %s when everything is refetched', async (_case, error, title) => {
    api.check.mockRejectedValue(error);
    open();
    await waitFor(() => expect(heading()).toEqual([title]));

    await act(() => queryClient.invalidateQueries());

    expect(api.check).toHaveBeenCalledTimes(1);
    expect(heading()).toEqual([title]);
  });

  it('does not ask about the link while the change runs, also when the ended session drops the answers', async () => {
    let finish: (value: object) => void = () => undefined;
    api.change.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    open();
    await submit();

    await act(() => queryClient.resetQueries());
    expect(api.check).toHaveBeenCalledTimes(1);

    await act(async () => finish({ message: 'OK' }));
    await waitFor(() => expect(heading()).toEqual([en.success.title]));
  });

  it('says at the field that the two passwords differ, and sends nothing', async () => {
    open();
    await submit(`${NEW_PASSWORD}x`);

    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(api.change).not.toHaveBeenCalled();
  });

  it('sends one request when the form is submitted twice before the next render', async () => {
    api.change.mockReturnValue(new Promise(() => undefined));
    const { container } = open();
    await fill();
    const form = container.querySelector('form') as HTMLFormElement;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(api.change).toHaveBeenCalled());
    expect(api.change).toHaveBeenCalledTimes(1);
  });

  it('shows a refused password at the field and keeps the link usable', async () => {
    api.change.mockRejectedValueOnce(
      refusal(400, 'Policy', { policyErrors: [{ code: 'HIBP_PWNED', message: 'This password was leaked' }] }),
    );
    open();
    await submit();

    expect(await screen.findByText(/appeared in a known data breach/)).toBeInTheDocument();
    expect(heading()).toEqual([en.title]);
    expect(screen.queryByText(/was not accepted/)).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: en.submit }));
    await waitFor(() => expect(heading()).toEqual([en.success.title]));
  });

  it('keeps the form after a refused input that is not about the link', async () => {
    api.change.mockRejectedValue(refusal(400, 'password must be a string'));
    open();
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(/was not accepted/);
    expect(heading()).toEqual([en.title]);
  });

  it.each([
    ['a link that died while the form was open', 'Invalid token', DEAD],
    ['a block that began meanwhile', 'PasswordResetBlockedAfterTwoFactorRecovery', en.blocked.title],
  ])('shows %s after submitting', async (_case, message, title) => {
    api.change.mockRejectedValue(refusal(403, message));
    open();
    await submit();

    await waitFor(() => expect(heading()).toEqual([title]));
  });

  it('keeps the typed passwords when submitting fails', async () => {
    api.change.mockRejectedValue(new TypeError('Failed to fetch'));
    open();
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('server could not be reached');
    expect(screen.getByLabelText(en.inputs.password, { selector: 'input' })).toHaveValue(NEW_PASSWORD);
  });

  it('scrolls the failure into view, also where the browser answers that with a promise', async () => {
    const scrollIntoView = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    api.change.mockRejectedValue(new TypeError('Failed to fetch'));
    open();
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('server could not be reached');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    // A returned promise would crash here, when React runs it as the clean-up.
    cleanup();
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  it('speaks German', async () => {
    useTranslationState.getState().setLanguage('de');
    api.check.mockRejectedValue(refusal(403, 'Invalid token'));
    open();

    expect(await screen.findByText(de.deadLink.advice)).toBeInTheDocument();
    expect(heading()).toEqual(['Dieser Link funktioniert nicht mehr']);
    expect(screen.getByRole('button', { name: 'Zur Anmeldung' })).toBeInTheDocument();
  });
});
