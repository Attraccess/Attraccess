import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@attraccess/react-query-client';
import { SetPasswordForm } from './index';

const state = vi.hoisted(() => ({
  apiError: vi.fn(),
  callbacks: {} as { onError: (error: unknown) => void },
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ showToast: vi.fn(), apiError: state.apiError }),
}));
vi.mock('../../../../../components/PasswordField', () => ({
  PasswordField: (props: { serverErrors: unknown[] }) => <output>{props.serverErrors.length}</output>,
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useSetUserPassword: (_key: unknown, callbacks: typeof state.callbacks) => {
    state.callbacks = callbacks;
    return { mutate: vi.fn(), isPending: false };
  },
}));
const apiError = (status: number, body: object) =>
  new ApiError(
    { method: 'POST', url: '/users/7/password' },
    { url: '/users/7/password', ok: false, status, statusText: 'Refused', body },
    'Refused',
  );
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it.each(['UserPermissionsExceedYourOwn', 'You cannot change the password of an SSO user'])(
  'explains the refusal %s in the language of the administrator',
  (message) => {
    render(<SetPasswordForm userId={7} />);
    const error = apiError(403, { message });
    act(() => state.callbacks.onError(error));
    const { tExists, baseTranslationKey } = state.apiError.mock.calls[0][0];
    expect(state.apiError.mock.calls[0][0].error).toBe(error);
    expect(tExists(`${baseTranslationKey}.${message}.title`)).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('0');
  },
);

it('shows a broken password policy at the field instead of a message', () => {
  render(<SetPasswordForm userId={7} />);
  const errors = [{ code: 'PASSWORD_REUSED', params: { historySize: 3 } }];
  act(() => state.callbacks.onError(apiError(400, { policyErrors: errors })));
  expect(state.apiError).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('1');
});
