import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HeroUIRouter } from '../../../test-utils/HeroUIRouter';
import { ManageResourceGroups } from './index';
import { failedQuery } from '../../../test-utils/failedQuery';
const state = vi.hoisted(() => ({
  add: vi.fn(),
  remove: vi.fn(),
  error: vi.fn(),
  groupsFailure: undefined as object | undefined,
  refetchGroups: vi.fn(),
  resourceRequest: undefined as (() => Promise<unknown>) | undefined,
  groups: [
    { id: 1, name: 'Printers', description: 'Additive manufacturing' },
    { id: 2, name: 'Workshop', description: '' },
  ],
}));
vi.mock('@attraccess/react-query-client', () => ({
  UseResourceIntroductionsGetPeopleKeyFn: (params: unknown) => ['introductions', params],
  useGetAllResourcesKey: 'resources',
  UseGetOneResourceByIdKeyFn: ({ path: { id } }: { path: { id: number } }) => ['resource', id],
  useGetOneResourceById: ({ path: { id } }: { path: { id: number } }) =>
    useQuery({
      queryKey: ['resource', id],
      staleTime: Infinity,
      queryFn: state.resourceRequest ?? (() => Promise.resolve({ id, name: 'Printer', groups: [state.groups[0]] })),
    }),
  useResourceGroupsGetMany: () => state.groupsFailure ?? { data: state.groups, refetch: state.refetchGroups },
  useResourceGroupsAddResource: () => ({ mutateAsync: state.add }),
  useResourceGroupsRemoveResource: () => ({ mutateAsync: state.remove }),
}));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({ error: state.error }) }));
vi.mock('../../resource-groups/upsertModal/resourceGroupUpsertModal', () => ({
  ResourceGroupUpsertModal: ({
    children,
    onUpserted,
  }: {
    children: (open: () => void) => ReactNode;
    onUpserted: (group: { id: number; name: string }) => void;
  }) => children(() => onUpserted({ id: 3, name: 'New lab' })),
}));
let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  state.groupsFailure = undefined;
  state.resourceRequest = undefined;
  state.add.mockResolvedValue(undefined);
  state.remove.mockResolvedValue(undefined);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['resource', 7], { id: 7, name: 'Printer', groups: [state.groups[0]] });
});
afterEach(() => {
  cleanup();
  client.clear();
});
function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}
function mount(hideHeader = false) {
  return render(
    <MemoryRouter initialEntries={['/resources/7']}>
      <HeroUIRouter>
        <QueryClientProvider client={client}>
          <ManageResourceGroups resourceId={7} hideHeader={hideHeader} />
        </QueryClientProvider>
        <Location />
      </HeroUIRouter>
    </MemoryRouter>,
  );
}
it('optimistically adds membership, locks the pending row and invalidates both resource queries', async () => {
  let resolve!: () => void;
  state.add.mockImplementation(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Add Printer to Workshop' }));
  expect(state.add).toHaveBeenCalledWith({ path: { groupId: 2, resourceId: 7 } });
  expect(client.getQueryData(['resource', 7])).toMatchObject({ groups: [{ id: 1 }, { id: 2 }] });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Printer from Workshop' })).toBeDisabled());
  await act(async () => resolve());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Printer from Workshop' })).not.toBeDisabled());
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['resources'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['resource', 7] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['introductions', { path: { resourceId: 7 } }] });
  await userEvent.click(screen.getByRole('button', { name: 'Actions for Workshop' }));
  expect(await screen.findByRole('menuitem', { name: 'Open group' })).toHaveAttribute('href', '/resource-groups/2');
});
it('opens a group from a click anywhere in its row, but not from its add or remove button', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
  mount();
  await userEvent.click(screen.getByRole('button', { name: 'Add Printer to Workshop' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Printer from Workshop' })).not.toBeDisabled());
  expect(state.add).toHaveBeenCalledWith({ path: { groupId: 2, resourceId: 7 } });
  expect(screen.getByTestId('location')).toHaveTextContent(/^\/resources\/7$/);

  await userEvent.click(screen.getByRole('button', { name: 'Remove Printer from Workshop' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add Printer to Workshop' })).not.toBeDisabled());
  expect(state.remove).toHaveBeenCalledWith({ path: { groupId: 2, resourceId: 7 } });
  expect(screen.getByTestId('location')).toHaveTextContent(/^\/resources\/7$/);

  await userEvent.click(within(screen.getByRole('row', { name: /Printers/ })).getByText('Additive manufacturing'));
  expect(screen.getByTestId('location')).toHaveTextContent(/^\/resource-groups\/1$/);
});
it('removes existing membership and restores the previous cache on a rejected change', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
  mount(true);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Printer from Printers' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add Printer to Printers' })).not.toBeDisabled());
  expect(state.remove).toHaveBeenCalledWith({ path: { groupId: 1, resourceId: 7 } });
  expect(client.getQueryData(['resource', 7])).toMatchObject({ groups: [] });
  state.add.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: 'Add Printer to Workshop' }));
  await waitFor(() =>
    expect(state.error).toHaveBeenCalledWith({ title: 'Could not update group membership. Please try again.' }),
  );
  expect(client.getQueryData(['resource', 7])).toMatchObject({ groups: [] });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add Printer to Workshop' })).not.toBeDisabled());
});
it('filters and searches groups and assigns a newly created group', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
  mount();
  const choose = async (option: string) => {
    await userEvent.click(screen.getByRole('button', { name: /Assignment$/ }));
    await userEvent.click(await screen.findByRole('option', { name: option }));
  };
  await choose('Available · 1');
  expect(screen.queryByText('Printers')).toBeNull();
  expect(screen.getByText('Workshop')).toBeTruthy();
  await choose('Assigned · 1');
  expect(screen.queryByText('Workshop')).toBeNull();
  expect(screen.getByText('Printers')).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText('Search groups…'), { target: { value: 'unknown' } });
  expect(await screen.findByText('No entries match your search and filters')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
  expect(await screen.findByText('Workshop')).toBeTruthy();
  expect(screen.getByText('Printers')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'New group' }));
  await waitFor(() => expect(state.add).toHaveBeenCalledWith({ path: { groupId: 3, resourceId: 7 } }));
  expect(client.getQueryData(['resource', 7])).toMatchObject({ groups: [{ id: 1 }, { id: 3 }] });
});
it('lists the assigned groups first by default, each part alphabetically', () => {
  const groups = state.groups;
  state.groups = [
    { id: 4, name: 'Assembly', description: '' },
    { id: 1, name: 'Printers', description: '' },
    { id: 2, name: 'Workshop', description: '' },
    { id: 3, name: 'Ceramics', description: '' },
  ];
  try {
    client.setQueryData(['resource', 7], { id: 7, name: 'Printer', groups: [state.groups[1], state.groups[3]] });
    const { container } = mount();
    const rows = [...container.querySelectorAll('[data-assigned]')];
    // Ceramics (3) and Printers (1) are assigned; Assembly (4) and Workshop (2) are not.
    expect(rows.map((row) => row.getAttribute('data-cy'))).toEqual([
      'resource-group-row-3',
      'resource-group-row-1',
      'resource-group-row-4',
      'resource-group-row-2',
    ]);
  } finally {
    state.groups = groups;
  }
});

it('shows no group as unassigned when the resource cannot be loaded, and retries only the resource', async () => {
  client.removeQueries();
  let fail = true;
  const request = vi.fn(() =>
    fail
      ? Promise.reject(new Error('offline'))
      : Promise.resolve({ id: 7, name: 'Printer', groups: [state.groups[0]] }),
  );
  state.resourceRequest = request;
  mount();
  expect(await screen.findByText('Could not load the entries')).toBeTruthy();
  expect(screen.queryByText('Printers')).toBeNull();
  expect(screen.queryByRole('button', { name: /Add Printer/ })).toBeNull();
  fail = false;
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: 'Remove Printer from Printers' })).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(2);
  expect(state.refetchGroups).not.toHaveBeenCalled();
});

it('shows that the groups could not be loaded, with a retry', async () => {
  const failure = failedQuery();
  const request = vi.fn();
  state.groupsFailure = failure;
  state.resourceRequest = request;
  mount();
  expect(await screen.findByText('Could not load the entries')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('shows no group as unassigned while the resource loads', () => {
  client.removeQueries();
  state.resourceRequest = () => new Promise(() => undefined);
  mount();
  expect(screen.getByRole('progressbar')).toBeTruthy();
  expect(screen.queryByText('Printers')).toBeNull();
});

it('retries both lists when both failed', async () => {
  client.removeQueries();
  const failure = failedQuery();
  const request = vi.fn(() => Promise.reject(new Error('offline')));
  state.groupsFailure = failure;
  state.resourceRequest = request;
  mount();
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).not.toHaveAttribute('data-pending'));
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(failure.refetch).toHaveBeenCalledOnce();
});
