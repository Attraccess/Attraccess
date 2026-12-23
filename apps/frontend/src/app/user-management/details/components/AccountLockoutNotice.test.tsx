import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UseGetUserLockoutKeyFn } from '@attraccess/react-query-client';
import { AccountLockoutNotice } from './AccountLockoutNotice';

const state = vi.hoisted(() => ({
  lockedUntil: null as string | null,
  permissions: ['users.update'] as string[],
  me: 1,
  isLoadingError: false,
  enabled: undefined as boolean | undefined,
  unlock: vi.fn(),
  options: {} as { onSuccess: () => void; onError: (error: unknown) => void },
  success: vi.fn(),
  apiError: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetUserLockout: (_input: unknown, _key: unknown, options: { enabled: boolean }) => {
    state.enabled = options.enabled;
    return state.isLoadingError
      ? { data: undefined, isLoadingError: true }
      : { data: { lockedUntil: state.lockedUntil }, isLoadingError: false };
  },
  useUnlockUser: (_key: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.unlock, isPending: false };
  },
}));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: state.me },
    hasPermission: (permission: string) => state.permissions.includes(permission),
  }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError }),
}));

const queryClient = new QueryClient();
const mount = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <AccountLockoutNotice userId={7} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.lockedUntil = '2030-05-04T10:15:00.000Z';
  state.permissions = ['users.update'];
  state.isLoadingError = false;
  state.me = 1;
});
afterEach(cleanup);

it('shows how long the account is locked and unlocks it', async () => {
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  mount();
  expect(screen.getByText(/^Locked until .*2030/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
  expect(state.unlock).toHaveBeenCalledWith({ path: { id: 7 } });

  act(() => state.options.onSuccess());
  expect(invalidate).toHaveBeenCalledWith({ queryKey: UseGetUserLockoutKeyFn({ path: { id: 7 } }) });
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'User unlocked' }));

  const refusal = new Error('UserPermissionsExceedYourOwn');
  act(() => state.options.onError(refusal));
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error: refusal }));
});

it('shows the lock of your own account without a way to lift it', () => {
  state.me = 7;
  mount();
  expect(screen.getByText(/^Locked until .*2030/)).toBeInTheDocument();
  expect(screen.getByText(/another administrator can lift it/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Unlock' })).not.toBeInTheDocument();
});

it('shows nothing for an account that is not locked', () => {
  state.lockedUntil = null;
  const { container } = mount();
  expect(container).toBeEmptyDOMElement();
});

it('neither asks nor shows anything without users.update', () => {
  state.permissions = [];
  const { container } = mount();
  expect(state.enabled).toBe(false);
  expect(container).toBeEmptyDOMElement();
});

it('says so when the lock cannot be checked, instead of looking unlocked', () => {
  state.isLoadingError = true;
  mount();
  expect(screen.getByText(/^Could not check whether the account is locked/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Unlock' })).not.toBeInTheDocument();
});
