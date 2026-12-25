import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import { Providers } from '@attraccess/ui';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcceptInvitation } from '.';
import { ToastProvider } from '../../components/toastProvider';

const state = vi.hoisted(() => ({ onError: undefined as undefined | ((error: Error) => void) }));

vi.mock('../../hooks/useAuth', () => ({ useLogin: () => ({ mutate: vi.fn() }) }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useAcceptInvitation: (_mutationKey: unknown, callbacks: { onError: (error: Error) => void }) => {
    state.onError = callbacks.onError;
    return { mutate: vi.fn(), isPending: false };
  },
}));
vi.mock('../../components/PasswordField', () => ({ PasswordField: () => null }));

afterEach(() => {
  act(() => {
    toast.dismiss();
    useTranslationState.getState().setLanguage('en');
  });
  cleanup();
});

const refusal = (status: number, message: string) =>
  new ApiError(
    { method: 'POST', url: '/users/accept-invitation' },
    { url: '/users/accept-invitation', ok: false, status, statusText: 'Refused', body: { message } },
    message,
  );

describe.each([
  {
    language: 'en' as const,
    invalid: ['This invitation link no longer works', /already used or is not valid.*"Forgot password\?"/],
    expired: ['This invitation link has expired', /"Forgot password\?" on the sign-in page/],
    other: 'Server Error',
  },
  {
    language: 'de' as const,
    invalid: ['Dieser Einladungslink funktioniert nicht mehr', /bereits verwendet.*„Passwort vergessen\?“/],
    expired: ['Dieser Einladungslink ist abgelaufen', /„Passwort vergessen\?“ auf der Anmeldeseite/],
    other: 'Server Fehler',
  },
])('a refused invitation in $language', ({ language, invalid, expired, other }) => {
  it.each([
    ['a used or invalid link', 401, 'UserEmailInvalidVerificationTokenException', invalid],
    ['an expired link', 401, 'UserEmailVerificationTokenExpiredException', expired],
    ['any other error', 500, 'Something broke', [other, 'Something broke']],
  ])('explains %s', async (_case, status, message, [title, description]) => {
    useTranslationState.getState().setLanguage(language);
    const errorToast = vi.spyOn(toast, 'error');
    render(
      <Providers>
        <ToastProvider>
          <MemoryRouter initialEntries={['/accept?token=t&email=alex%40example.test']}>
            <AcceptInvitation />
          </MemoryRouter>
        </ToastProvider>
      </Providers>,
    );

    act(() => state.onError?.(refusal(status, message as string)));

    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(description)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('!!!');
    expect(errorToast).toHaveBeenLastCalledWith(
      title,
      expect.objectContaining({ duration: status === 401 ? 15000 : 5000 }),
    );
  });
});
