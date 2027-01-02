// The group card against real queries: loading, a load error with its retry, and filled look different
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceGroupCard } from './index';

const api = vi.hoisted(() => ({ group: vi.fn(), resources: vi.fn() }));
vi.mock('@attraccess/react-query-client', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    useResourceGroupsGetOne: (params: object, _key: unknown, options: object) =>
      useQuery({ queryKey: ['group', params], queryFn: () => api.group(), ...options }),
    useGetAllResources: (params: { query: { search?: string; page: number } }) =>
      useQuery({
        queryKey: ['resources', params],
        queryFn: () => api.resources(params.query.search, params.query.page),
      }),
    useResourceGroupIntroducersIsIntroducer: () => ({ data: undefined }),
  };
});
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useDebounce: (value: unknown) => value,
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => false, user: { id: 7 } }) }));
vi.mock('../../../components/ResourceListItem', () => ({
  ResourceListItem: ({ resource }: { resource: { name: string } }) => <p>{resource.name}</p>,
}));

const page = (...names: string[]) => ({ data: names.map((name, id) => ({ id, name })), total: names.length });
const FAILED = 'Could not load the resources';
const down = () => Promise.reject(new Error('down'));
/** A request that stays open until the returned function is called. */
function held(mock: typeof api.resources) {
  let release: (value: unknown) => void = () => undefined;
  mock.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  return (value: unknown) => release(value);
}

function mount(groupId: number | 'none') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const card = (search = '') => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ResourceGroupCard
          groupId={groupId}
          hideIfEmpty
          filter={{ search, onlyInUseByMe: false, onlyWithPermissions: false }}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(card());
  return { ...view, search: (text: string) => view.rerender(card(text)) };
}

beforeEach(() => {
  api.group.mockReset().mockResolvedValue({ name: 'Workshop' });
  api.resources.mockReset().mockResolvedValue(page('Laser cutter'));
});
afterEach(cleanup);

it.each([
  ['Ungrouped', 'none' as const],
  ['Workshop', 3],
])('shows loading, then the error with a retry that stays, then the resources (%s)', async (title, groupId) => {
  const release = held(api.resources);
  mount(groupId);
  expect(screen.getByLabelText('Loading resources…')).toBeInTheDocument();
  release(Promise.reject(new Error('down')));
  expect(await screen.findByText(FAILED)).toBeInTheDocument();
  expect(screen.getByText(title)).toBeInTheDocument();

  const retried = held(api.resources);
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
  expect(screen.getByText(FAILED)).toBeInTheDocument();
  retried(Promise.reject(new Error('down')));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).not.toHaveAttribute('data-pending'));
  expect(screen.getByText(FAILED)).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Laser cutter')).toBeInTheDocument();
  expect(screen.queryByText(FAILED)).toBeNull();
});

it('does not show the error of one search for another', async () => {
  api.resources.mockImplementation((search?: string) => (search ? new Promise(() => undefined) : down()));
  const view = mount('none');
  await screen.findByText(FAILED);
  view.search('laser');
  expect(screen.queryByText(FAILED)).toBeNull();
  expect(screen.getByLabelText('Loading resources…')).toBeInTheDocument();
});

it('names a group that cannot be loaded as unknown, and loads it again on Retry', async () => {
  api.group.mockImplementation(down);
  mount(3);
  expect(await screen.findByText('Could not load the group')).toBeInTheDocument();
  expect(screen.getByText('Resource group')).toBeInTheDocument();
  expect(await screen.findByText('Laser cutter')).toBeInTheDocument();

  api.group.mockResolvedValue({ name: 'Workshop' });
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Workshop')).toBeInTheDocument();
  expect(screen.queryByText('Could not load the group')).toBeNull();
  expect(api.resources).toHaveBeenCalledTimes(1);
});

it('shows one error when both the group and its resources fail, and one Retry loads both', async () => {
  api.group.mockImplementation(down);
  api.resources.mockImplementation(down);
  mount(3);
  expect(await screen.findByText(FAILED)).toBeInTheDocument();
  expect(await screen.findByText('Resource group')).toBeInTheDocument();
  expect(screen.getAllByRole('alert')).toHaveLength(1);

  api.group.mockResolvedValue({ name: 'Workshop' });
  api.resources.mockResolvedValue(page('Laser cutter'));
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Workshop')).toBeInTheDocument();
  expect(await screen.findByText('Laser cutter')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('does not hide an empty group that could not be loaded', async () => {
  api.group.mockImplementation(down);
  api.resources.mockResolvedValue(page());
  mount(3);
  expect(await screen.findByText('Could not load the group')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByLabelText('Loading resources…')).toBeNull());
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});

it('shows the error of a page that cannot be loaded instead of the earlier rows', async () => {
  api.resources.mockImplementation((_search: string, number: number) =>
    number === 1 ? Promise.resolve({ ...page('Laser cutter'), total: 21 }) : down(),
  );
  mount('none');
  await screen.findByText('Laser cutter');
  await userEvent.click(screen.getByRole('button', { name: /next/i }));
  expect(await screen.findByText(FAILED)).toBeInTheDocument();
  expect(screen.queryByText('Laser cutter')).toBeNull();
});
