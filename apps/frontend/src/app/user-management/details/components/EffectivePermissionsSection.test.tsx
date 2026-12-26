import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../../../test-utils/sdk-mock';
import { EffectivePermissionsSection } from './EffectivePermissionsSection';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
const state = vi.hoisted(() => ({ mayManageRoles: true }));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({
    hasPermission: (permission: string) => state.mayManageRoles && permission === 'users.roles.manage',
  }),
}));

const requests = () => [sdk.listRoles, sdk.listPermissions, sdk.getUserRoleAssignments].map((op) => vi.mocked(op));

beforeEach(() => {
  state.mayManageRoles = true;
  for (const request of requests()) request.mockResolvedValue(sdkResult([]));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

let client: QueryClient;
function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <EffectivePermissionsSection userId={7} />
    </QueryClientProvider>,
  );
}
const EMPTY = 'No permissions assigned.';

it('says that nothing is assigned once all three requests found nothing', async () => {
  show();
  expect(await screen.findByText(EMPTY)).toBeTruthy();
});

it.each([0, 1, 2])('shows an error with Retry, not "no permissions", when request %d fails', async (failing) => {
  requests()[failing].mockRejectedValue(new TypeError('offline'));
  show();

  expect(await screen.findByText('Could not load the permissions')).toBeTruthy();
  expect(screen.queryByText(EMPTY)).toBeNull();

  requests()[failing].mockResolvedValue(sdkResult([]));
  await userEvent.click(screen.getByRole('button', { name: /retry/i }));

  expect(await screen.findByText(EMPTY)).toBeTruthy();
  // Only the failed request was repeated.
  expect(requests().map((request) => request.mock.calls.length)).toEqual(
    [0, 1, 2].map((index) => (index === failing ? 2 : 1)),
  );
});

it('repeats every failed request with one Retry', async () => {
  for (const request of requests()) request.mockRejectedValue(new TypeError('offline'));
  show();
  expect(await screen.findByText('Could not load the permissions')).toBeTruthy();

  for (const request of requests()) request.mockResolvedValue(sdkResult([]));
  await userEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(await screen.findByText(EMPTY)).toBeTruthy();
});

it('keeps what it shows when a later refresh fails', async () => {
  show();
  await screen.findByText(EMPTY);

  for (const request of requests()) request.mockRejectedValue(new TypeError('offline'));
  await act(() => client.refetchQueries());
  expect(requests().map((request) => request.mock.calls.length)).toEqual([2, 2, 2]);
  expect(screen.getByText(EMPTY)).toBeTruthy();
  expect(screen.queryByText('Could not load the permissions')).toBeNull();
});

it('names the permission a viewer needs, and asks for nothing', async () => {
  state.mayManageRoles = false;
  show();

  expect(screen.getByText('You need the permission “Manage User Roles” to see this.')).toBeTruthy();
  expect(screen.queryByText(EMPTY)).toBeNull();
  expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  await waitFor(() => requests().forEach((request) => expect(request).not.toHaveBeenCalled()));
});
