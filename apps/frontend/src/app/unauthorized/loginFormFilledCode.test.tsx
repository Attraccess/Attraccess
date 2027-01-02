import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginForm } from './loginForm';
import { useSignInMemory } from './useSignInMemory';
import { TestWrapper } from '../../test-utils/wrappers';

const loginMock = vi.fn();

vi.mock('../../utils/live-updates', () => ({ resumeLiveUpdates: vi.fn(), stopLiveUpdates: vi.fn() }));

vi.mock('@attraccess/react-query-client', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return {
    UseGetCurrentKeyFn: () => ['current-user'],
    useCreateSession: (_mutationKey: unknown, options: { onSuccess?: () => void }) =>
      useMutation({
        mutationFn: (data: { body: unknown }) => loginMock(data.body),
        onSuccess: options.onSuccess,
      }),
    ApiError: class ApiError extends Error {},
  };
});

vi.mock('../../utils/apiError', () => ({ getTranslationKeyForApiError: () => ({ key: 'api.generic' }) }));

const apiFailure = (message: string) => Object.assign(new Error(message), { body: { message } });
const renderLogin = () => render(<LoginForm />, { wrapper: TestWrapper });

describe('LoginForm – code filled by a password manager', () => {
  beforeEach(() => {
    useSignInMemory.setState({ identifier: '' });
    loginMock.mockReset().mockResolvedValue({});
  });

  const field = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`) as HTMLInputElement;
  const shownCode = () => screen.queryByRole('textbox', { name: 'Authenticator code' });
  const signIn = () => screen.getByRole('button', { name: 'Sign in' });
  // A manager writes the value and sends a plain `input` event.
  const fill = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });
  const values: Record<string, string> = { username: 'alice', password: 'secret', twoFactorCode: '012345' };

  it('keeps the field from people but in the form for password managers', () => {
    renderLogin();
    const code = field('twoFactorCode');
    expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    expect(code).toHaveAttribute('tabindex', '-1');
    expect(code).toBeEnabled();
    expect(code.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(shownCode()).not.toBeInTheDocument();
    expect(document.querySelectorAll('input[name="twoFactorCode"]')).toHaveLength(1);
  });

  it('takes no focus from a press where the field is concealed', () => {
    renderLogin();
    const code = field('twoFactorCode');
    // `false` means the press was cancelled, which is what keeps the focus away.
    expect(fireEvent.mouseDown(code)).toBe(false);
    fill('twoFactorCode', '012345');
    expect(fireEvent.mouseDown(code)).toBe(true);
  });

  it.each([
    ['username', 'password', 'twoFactorCode'],
    ['twoFactorCode', 'username', 'password'],
    ['username', 'twoFactorCode', 'password'],
  ])('shows the code and sends all three once when filled as %s, %s, %s', async (...order) => {
    const user = userEvent.setup();
    renderLogin();
    const code = field('twoFactorCode');
    order.forEach((name) => fill(name, values[name]));
    expect(shownCode()).toBe(code);
    expect(code).toHaveValue('012345');
    expect(code).not.toHaveAttribute('tabindex', '-1');
    expect(screen.getByText('Authenticator code filled in.')).toBeInTheDocument();
    // Nothing is sent until someone, or the manager, submits.
    expect(loginMock).not.toHaveBeenCalled();
    await user.click(signIn());
    await waitFor(() => expect(loginMock).toHaveBeenCalled());
    expect(loginMock.mock.calls).toEqual([
      [{ username: 'alice', password: 'secret', twoFactorCode: '012345', tokenLocation: 'cookie' }],
    ]);
  });

  it('reads the code from the input when the form is submitted, as for the other fields', async () => {
    renderLogin();
    Object.entries(values).forEach(([name, value]) => (field(name).value = value));
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);
    await waitFor(() => expect(loginMock).toHaveBeenCalledWith(expect.objectContaining({ twoFactorCode: '012345' })));
  });

  it('leaves an incomplete code out and goes to the usual second step', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorRequired'));
    const user = userEvent.setup();
    renderLogin();
    fill('username', 'alice');
    fill('password', 'secret');
    fill('twoFactorCode', '012');
    await user.click(signIn());
    expect(loginMock).toHaveBeenCalledWith({ username: 'alice', password: 'secret', tokenLocation: 'cookie' });
    expect(await screen.findByRole('button', { name: 'Verify code' })).toBeInTheDocument();
    expect(shownCode()).toHaveValue('');
    expect(document.querySelectorAll('input[name="twoFactorCode"]')).toHaveLength(1);
  });

  it('asks for a new code in the second step when the filled one is refused', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorInvalidCode'));
    const user = userEvent.setup();
    renderLogin();
    Object.entries(values).forEach(([name, value]) => fill(name, value));
    await user.click(signIn());
    await waitFor(() => expect(loginMock).toHaveBeenCalled());
    await waitFor(() => expect(shownCode()).toHaveFocus());
    expect(shownCode()).toHaveValue('');
    await user.keyboard('607072');
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(2));
    expect(loginMock).toHaveBeenLastCalledWith({
      username: 'alice',
      password: 'secret',
      twoFactorCode: '607072',
      tokenLocation: 'cookie',
    });
  });

  it('forgets the code after a refused password', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('UnkownUserOrPasswordException'));
    const user = userEvent.setup();
    renderLogin();
    Object.entries(values).forEach(([name, value]) => fill(name, value));
    await user.click(signIn());
    await waitFor(() => expect(field('twoFactorCode')).toHaveValue(''));
    expect(shownCode()).not.toBeInTheDocument();
  });

  it('forgets the code when someone types another name', async () => {
    const user = userEvent.setup();
    renderLogin();
    Object.entries(values).forEach(([name, value]) => fill(name, value));
    await user.type(field('username'), 'x');
    expect(field('twoFactorCode')).toHaveValue('');
    expect(shownCode()).not.toBeInTheDocument();
  });

  it('forgets the code with "Back to sign in"', async () => {
    loginMock.mockRejectedValueOnce(apiFailure('TwoFactorInvalidCode'));
    const user = userEvent.setup();
    renderLogin();
    Object.entries(values).forEach(([name, value]) => fill(name, value));
    await user.click(signIn());
    await user.click(await screen.findByRole('button', { name: 'Back to sign in' }));
    expect(field('twoFactorCode')).toHaveValue('');
    expect(shownCode()).not.toBeInTheDocument();
  });
});
