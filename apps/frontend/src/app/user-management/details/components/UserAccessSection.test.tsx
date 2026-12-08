import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UseGetOneUserByIdKeyFn, useFindManyKey } from '@attraccess/react-query-client';
import { UserAccessSection } from './UserAccessSection';
import API_ERRORS_EN from '../../../../global-translations/api-errors.en.json';
import API_ERRORS_DE from '../../../../global-translations/api-errors.de.json';

const state = vi.hoisted(() => ({
  user: undefined as Record<string, unknown> | undefined,
  me: 1,
  permissions: ['users.update'] as string[],
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
  options: {} as { onSuccess: (user: Record<string, unknown>) => void; onError: (error: unknown) => void },
  success: vi.fn(),
  apiError: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetOneUserById: () => ({ data: state.user }),
  useSetUserDisabled: (_key: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.mutate, mutateAsync: state.mutateAsync, isPending: false };
  },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
}));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: state.me }, hasPermission: (key: string) => state.permissions.includes(key) }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError }),
}));

function show(client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <UserAccessSection userId={7} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    user: { id: 7, username: 'ada', isDisabled: false },
    me: 1,
    permissions: ['users.update'],
  });
});
afterEach(cleanup);

it('disables a user only after the confirmation that their sessions end', async () => {
  show();

  await userEvent.click(screen.getByRole('button', { name: 'disable.actions.disable' }));
  expect(state.mutateAsync).not.toHaveBeenCalled();
  expect(await screen.findByText('disable.modal.description')).toBeTruthy();
  await userEvent.click(document.querySelector('[data-cy="admin-disable-user-confirm-button"]') as HTMLElement);

  await waitFor(() => expect(state.mutateAsync).toHaveBeenCalledWith({ path: { id: 7 }, body: { isDisabled: true } }));
});

it('keeps the confirmation open when disabling fails', async () => {
  state.mutateAsync.mockRejectedValueOnce(new Error('Cannot disable the last administrator'));
  show();

  await userEvent.click(screen.getByRole('button', { name: 'disable.actions.disable' }));
  await screen.findByText('disable.modal.description');
  await userEvent.click(document.querySelector('[data-cy="admin-disable-user-confirm-button"]') as HTMLElement);

  await waitFor(() => expect(state.mutateAsync).toHaveBeenCalled());
  expect(screen.getByText('disable.modal.description')).toBeTruthy();
});

it('enables a disabled user without asking', async () => {
  state.user = { id: 7, username: 'ada', isDisabled: true };
  show();

  expect(screen.getByText('disable.disabledDescription')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'disable.actions.enable' }));

  expect(state.mutate).toHaveBeenCalledWith({ path: { id: 7 }, body: { isDisabled: false } });
});

it('is hidden for your own account and without users.update', () => {
  state.me = 7;
  const own = show();
  expect(own.container).toBeEmptyDOMElement();
  own.unmount();

  state.me = 1;
  state.permissions = ['users.read'];
  expect(show().container).toBeEmptyDOMElement();
});

it('confirms the change, refreshes this user and the list, and shows API errors with the api-errors translations', () => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  show(client);

  state.options.onSuccess({ id: 7, username: 'ada', isDisabled: true });
  expect(state.success).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'disable.success.disabled', description: 'disable.success.disabledDescription' }),
  );
  expect(invalidate).toHaveBeenCalledWith({ queryKey: UseGetOneUserByIdKeyFn({ path: { id: 7 } }) });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: [useFindManyKey] });
  expect(invalidate).toHaveBeenCalledTimes(2);

  const error = new Error('Cannot disable the last administrator');
  state.options.onError(error);
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error, baseTranslationKey: 'apiErrors' }));
});

it.each(['CannotDisableOwnAccount', 'Cannot disable the last administrator', 'UserNotFoundException'])(
  'translates the %s error of the disable endpoint in en and de',
  (message) => {
    for (const translations of [API_ERRORS_EN, API_ERRORS_DE] as Record<string, { title?: string }>[]) {
      expect(translations[message]?.title).toBeTruthy();
    }
  },
);
