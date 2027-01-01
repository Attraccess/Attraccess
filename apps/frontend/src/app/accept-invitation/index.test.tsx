import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMutation } from '@tanstack/react-query';
import { Route } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcceptInvitation } from '.';
import { TestWrapper } from '../../test-utils/wrappers';
import { refusal } from '../../test-utils/linkPage';
import en from './en.json';
import de from './de.json';

const api = vi.hoisted(() => ({ check: vi.fn(), accept: vi.fn(), login: vi.fn(), signedIn: false }));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: api.signedIn }),
  useLogin: () => ({ mutate: api.login }),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  checkInvitation: api.check,
  useAcceptInvitation: (_key: unknown, options: object) => useMutation({ mutationFn: api.accept, ...options }),
  useGetPublicPasswordPolicy: () => ({ data: undefined }),
}));

const NEW_PASSWORD = 'Correct-Hummingbird-9!plate';
const DEAD = 'This link no longer works';
const account = { username: 'alex', email: 'alex@example.test' };

function open(search = 'token=secret&email=alex%40example.test') {
  return render(
    <TestWrapper
      initialRoute={`/accept-invitation?${search}`}
      routes={
        <>
          <Route path="/accept-invitation" element={<AcceptInvitation />} />
          <Route path="/forgot-password" element={<p>forgot password page</p>} />
          <Route path="/" element={<p>app</p>} />
        </>
      }
    />,
  );
}

async function fill() {
  const input = await screen.findByLabelText(en.inputs.password.label, { selector: 'input' });
  fireEvent.change(input, { target: { value: NEW_PASSWORD } });
  fireEvent.change(screen.getByLabelText(en.inputs.confirmPassword.label, { selector: 'input' }), {
    target: { value: NEW_PASSWORD },
  });
}

async function submit() {
  await fill();
  await userEvent.setup().click(screen.getByRole('button', { name: en.actions.acceptInvitation }));
}

const heading = () => screen.getAllByRole('heading', { level: 1 }).map((h1) => h1.textContent);

beforeEach(() => {
  api.check.mockReset().mockResolvedValue({ data: account });
  api.accept.mockReset().mockResolvedValue({ username: 'alex' });
  api.login.mockReset();
  api.signedIn = false;
});

afterEach(() => {
  useTranslationState.getState().setLanguage('en');
  cleanup();
});

describe('AcceptInvitation', () => {
  it.each(['', 'token=secret', 'email=alex%40example.test'])(
    'explains the incomplete link "%s" without asking the server',
    async (search) => {
      open(search);

      expect(heading()).toEqual([DEAD]);
      expect(screen.getByText(en.deadLink.advice)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Go to sign in' })).toBeInTheDocument();
      expect(api.check).not.toHaveBeenCalled();
    },
  );

  it('shows the account of a working link and signs in after accepting', async () => {
    open();

    expect(await screen.findByText('Your username: alex')).toBeInTheDocument();
    expect(screen.getByText('Email address: alex@example.test')).toBeInTheDocument();
    expect(heading()).toEqual([en.title]);

    await submit();
    await waitFor(() => expect(screen.getByText('app')).toBeInTheDocument());
    expect(api.login).toHaveBeenCalledWith({ username: 'alex', password: NEW_PASSWORD, tokenLocation: 'cookie' });
  });

  it('shows a used link on opening, without account data, and leads to "Forgot password"', async () => {
    api.check.mockRejectedValue(refusal(401, 'UserEmailInvalidVerificationTokenException'));
    open();

    expect(await screen.findByText(en.deadLink.advice)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('alex');
    expect(screen.queryByLabelText(en.inputs.password.label)).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: en.deadLink.forgotPassword }));
    expect(screen.getByText('forgot password page')).toBeInTheDocument();
  });

  it('does not point a signed-in visitor at a button that is not there', async () => {
    api.signedIn = true;
    open('');

    expect(screen.getByText(en.deadLink.adviceSignedIn)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Attraccess' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.deadLink.forgotPassword })).not.toBeInTheDocument();
  });

  it('replaces the form when the link is refused on submitting', async () => {
    api.accept.mockRejectedValue(refusal(401, 'UserEmailVerificationTokenExpiredException'));
    open();
    await submit();

    await waitFor(() => expect(heading()).toEqual([DEAD]));
    expect(screen.queryByLabelText(en.inputs.password.label)).not.toBeInTheDocument();
  });

  it('keeps the typed password when submitting fails', async () => {
    api.accept.mockRejectedValue(refusal(503, 'Unavailable'));
    open();
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('server could not be reached');
    expect(screen.getByLabelText(en.inputs.password.label, { selector: 'input' })).toHaveValue(NEW_PASSWORD);
  });

  it('sends one request when the form is submitted twice before the next render', async () => {
    api.accept.mockReturnValue(new Promise(() => undefined));
    const { container } = open();
    await fill();
    const form = container.querySelector('form') as HTMLFormElement;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(api.accept).toHaveBeenCalled());
    expect(api.accept).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['refused input', refusal(400, 'password must be a string')],
    ['a refusal by a firewall', refusal(403, 'Forbidden')],
  ])('keeps the form after %s', async (_case, error) => {
    api.accept.mockRejectedValue(error);
    open();
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(/was not accepted/);
    expect(heading()).toEqual([en.title]);
  });

  it.each([
    ['a network error', new TypeError('Failed to fetch')],
    ['a refusal by a firewall', refusal(403, 'Forbidden')],
  ])('offers to try again after %s', async (_case, error) => {
    api.check.mockRejectedValueOnce(error);
    open();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Your username: alex')).toBeInTheDocument();
  });

  it('speaks German', async () => {
    useTranslationState.getState().setLanguage('de');
    open();

    expect(await screen.findByText('Ihr Benutzername: alex')).toBeInTheDocument();
    expect(heading()).toEqual([de.title]);
  });
});
