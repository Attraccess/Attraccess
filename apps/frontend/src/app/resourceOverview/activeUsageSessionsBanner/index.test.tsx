import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ActiveUsageSessionsBanner } from './index';
const state = vi.hoisted(() => ({
  total: 2,
  loading: false,
  listLoading: false,
  resources: [
    { id: 1, name: 'Lathe' },
    { id: 2, name: 'Saw' },
  ],
  end: vi.fn(),
  getActive: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  restricted: new Set<string>(),
}));
vi.mock('../../../hooks/useNetworkRestriction', () => ({
  useNetworkRestriction: () => ({ isRestricted: (action: string) => state.restricted.has(action) }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
  }))()),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, warning: state.warning }),
}));
vi.mock('../../../utils/apiError', () => ({
  getApiErrorCode: () => null,
  getTranslationKeyForApiError: () => ({ key: 'api.denied', errorMessage: 'Denied' }),
  isNetworkRestrictedError: (error: { body?: { message?: string } }) => error?.body?.message === 'NETWORK_RESTRICTED',
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetAllResourcesKey: 'resources',
  UseGetAllResourcesKeyFn: (params: unknown) => ['resources', params],
  resourceUsageGetActiveSession: async ({ path }: { path: { resourceId: number } }) => ({
    data: await state.getActive(path),
  }),
  useMessagingRequestSessionEndHelp: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  UseResourceUsageGetActiveSessionKeyFn: ({ path: { resourceId } }: { path: { resourceId: number } }) => [
    'active',
    resourceId,
  ],
  useGetAllResources: ({ query: { limit } }: { query: { limit: number } }) =>
    limit === 1
      ? { data: { total: state.total }, isLoading: state.loading, refetch: state.refetch }
      : { data: { data: state.resources }, isLoading: state.listLoading },
  useGetNetworkRestrictionStatusKey: 'network-status',
  useFindMaintenancesKey: 'maintenances',
  useListMaintenanceRequestsKey: 'maintenance-requests',
  useResourceUsageEndSession: (
    _mutationKey: unknown,
    options: Record<'onSuccess' | 'onError', (result: unknown, variables: unknown) => void>,
  ) => {
    // Like react-query: the hook-level callbacks run before the promise settles, with the sent variables.
    const mutateAsync = async (variables: { path: { resourceId: number } }) => {
      try {
        const ended = await state.end(variables);
        options.onSuccess(ended, variables);
        return ended;
      } catch (error) {
        options.onError(error, variables);
        throw error;
      }
    };
    return { mutateAsync };
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.total = 2;
  state.loading = false;
  state.listLoading = false;
  state.restricted = new Set();
  state.resources = [
    { id: 1, name: 'Lathe' },
    { id: 2, name: 'Saw' },
  ];
  state.end.mockImplementation(async ({ path }: { path: { resourceId: number } }) => ({ resourceId: path.resourceId }));
  // Each resource holds my session (user 1, usage id = resource id * 10) next to someone else's.
  state.getActive.mockImplementation(async ({ resourceId }: { resourceId: number }) => ({
    usages: [
      { id: resourceId * 10 + 1, userId: 2 },
      { id: resourceId * 10, userId: 1 },
    ],
  }));
});
afterEach(cleanup);
it('shows loading, hides an empty banner and filters to the current user sessions', () => {
  state.loading = true;
  let view = render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  expect(screen.getByText('loadingDescription')).toBeTruthy();
  view.unmount();
  state.loading = false;
  state.total = 0;
  view = render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  expect(view.container).toBeEmptyDOMElement();
  view.unmount();
  state.total = 2;
  const show = vi.fn();
  render(<ActiveUsageSessionsBanner onShowMySessions={show} />);
  fireEvent.click(screen.getByRole('button', { name: 'showMine' }));
  expect(show).toHaveBeenCalledOnce();
});
it('waits for the active resource list and supports cancelling', async () => {
  state.listLoading = true;
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  expect(await screen.findByText('modal.loadingList')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'modal.confirm' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'modal.cancel' }));
  expect(state.end).not.toHaveBeenCalled();
});
it('ends all sessions and invalidates both resource and active-session caches', async () => {
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  await screen.findByText('modal.completedTitle');
  expect(state.end).toHaveBeenCalledWith({ path: { resourceId: 1 }, body: { usageId: 10 } });
  expect(state.end).toHaveBeenCalledWith({ path: { resourceId: 2 }, body: { usageId: 20 } });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['active', 1] });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['resources'] });
  expect(state.refetch).toHaveBeenCalledOnce();
  expect(state.success).toHaveBeenCalledWith({ title: 'endedAll.success' });
});
it('keeps partial failures visible alongside successful resources', async () => {
  state.end.mockImplementation(async ({ path: { resourceId } }: { path: { resourceId: number } }) => {
    if (resourceId === 2) throw new Error('Denied');
    return { resourceId };
  });
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  expect(await screen.findByText('api.denied.description')).toBeTruthy();
  expect(screen.getByText('modal.successListTitle')).toBeTruthy();
  expect(screen.queryByText('modal.completedTitle')).toBeNull();
  expect(state.success).not.toHaveBeenCalled();
  await waitFor(() => expect(state.refetch).toHaveBeenCalledOnce());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['resources'] });
});
it('treats a resource where I no longer have a session as done without ending anything', async () => {
  state.getActive.mockImplementation(async ({ resourceId }: { resourceId: number }) => ({
    usages: resourceId === 2 ? [{ id: 21, userId: 2 }] : [{ id: 10, userId: 1 }],
  }));
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  await screen.findByText('modal.completedTitle');
  expect(state.end).toHaveBeenCalledExactlyOnceWith({ path: { resourceId: 1 }, body: { usageId: 10 } });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['active', 2] });
  expect(state.success).toHaveBeenCalledWith({ title: 'endedAll.success' });
});
it('keeps End all visible but disabled outside the allowed network, and says why', () => {
  state.restricted = new Set(['usage.end']);
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'endAll' })).toBeDisabled();
  expect(screen.getByRole('note').textContent).toBe('onlyLocal');
});
it('asks for the network status again when ending is refused for the network', async () => {
  state.end.mockRejectedValue({ body: { message: 'NETWORK_RESTRICTED' } });
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  await waitFor(() => expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['network-status'] }));
});
it('opens the dialog for the session a device kept running, and lists it as ended after a later try', async () => {
  const body = { code: 'DEVICE_ACTION_FAILED', failureKind: 'transport-dispatch', usageId: 20, canForceEnd: false };
  state.end.mockImplementation(async ({ path: { resourceId } }: { path: { resourceId: number } }) => {
    if (resourceId === 2) throw { status: 503, body };
    return { resourceId };
  });
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  const retry = await screen.findByRole('button', { name: 'retry' });
  state.end.mockResolvedValue({ resourceId: 2 });
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'retry' })).toBeNull());
  expect(state.end).toHaveBeenLastCalledWith({ path: { resourceId: 2 }, body: { usageId: 20 } });
  await waitFor(() => expect(screen.queryByText('end.noAnswer.unnamed')).toBeNull());
});
it('keeps the open dialogs usable while the list of sessions reloads after a failed end', async () => {
  const body = { code: 'DEVICE_ACTION_FAILED', failureKind: 'transport-dispatch', usageId: 20, canForceEnd: false };
  state.end.mockRejectedValue({ status: 503, body });
  const show = vi.fn();
  const view = render(<ActiveUsageSessionsBanner onShowMySessions={show} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  const retry = await screen.findByRole('button', { name: 'retry' });
  state.loading = true;
  view.rerender(<ActiveUsageSessionsBanner onShowMySessions={show} />);
  expect(screen.getByText('loadingDescription')).toBeTruthy();
  state.loading = false;
  view.rerender(<ActiveUsageSessionsBanner onShowMySessions={show} />);
  // The same button: dialogs that mount again together would make each other inert.
  expect(retry.isConnected).toBe(true);
  expect(retry.closest('[inert]')).toBeNull();
});
it('reports no success when a session ended although its device failed, and closes the dialog', async () => {
  state.end.mockImplementation(async ({ path: { resourceId } }: { path: { resourceId: number } }) => ({
    resourceId,
    ...(resourceId === 2 && { endedDespite: 'maintenance-requested' }),
  }));
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(state.warning).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: 'ended.titleNamed', description: 'ended.maintenance-requested' }),
  );
  expect(state.success).not.toHaveBeenCalled();
  expect(screen.queryByText('modal.completedTitle')).toBeNull();
});
it('reloads the resource list once, after the last session ended', async () => {
  const listReloads = () => state.invalidate.mock.calls.filter(([{ queryKey }]) => queryKey[0] === 'resources').length;
  let endLast = (_ended: unknown) => undefined as void;
  state.end.mockImplementation(({ path: { resourceId } }: { path: { resourceId: number } }) =>
    resourceId === 2 ? new Promise((resolve) => (endLast = resolve)) : Promise.resolve({ resourceId }),
  );
  render(<ActiveUsageSessionsBanner onShowMySessions={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'endAll' }));
  fireEvent.click(await screen.findByRole('button', { name: 'modal.confirm' }));
  await waitFor(() => expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['active', 1] }));
  expect(listReloads()).toBe(0);
  endLast({ resourceId: 2 });
  await screen.findByText('modal.completedTitle');
  expect(listReloads()).toBe(1);
});
