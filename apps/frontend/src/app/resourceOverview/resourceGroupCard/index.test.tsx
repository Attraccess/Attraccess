import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceGroupCard } from './index';
const state = vi.hoisted(() => ({
  resources: [] as { id: number; name: string }[],
  total: 0,
  fetched: true,
  status: 'success',
  manage: false,
  introducer: false,
  navigate: vi.fn(),
  query: vi.fn(),
  groupQuery: vi.fn(),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => state.navigate }));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key }),
    useDebounce: (value: unknown) => value,
  }))()),
  ...(await (() => ({ EmptyState: () => <p>No resources</p> }))()),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => state.manage, user: { id: 7 } }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useResourceGroupsGetOne: (...args: unknown[]) => {
    state.groupQuery(...args);
    return { data: { name: ' Workshop ', description: ' Shared tools ' }, status: state.status };
  },
  useGetAllResources: (args: unknown) => {
    state.query(args);
    return { data: { data: state.resources, total: state.total }, status: state.status, isFetched: state.fetched };
  },
  useResourceGroupIntroducersIsIntroducer: () => ({ data: { isIntroducer: state.introducer } }),
}));
vi.mock('../../../components/ResourceListItem', () => ({
  ResourceListItem: ({ resource, onPress }: { resource: { name: string }; onPress: () => void }) => (
    <button onClick={onPress}>{resource.name}</button>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.resources = [];
  state.total = 0;
  state.fetched = true;
  state.status = 'success';
  state.manage = false;
  state.introducer = false;
});
afterEach(cleanup);
it('hides an empty group only after fetching, and otherwise explains the empty state', () => {
  const view = render(<ResourceGroupCard groupId={3} hideIfEmpty />);
  expect(view.container.textContent).toBe('');
  view.rerender(<ResourceGroupCard groupId={3} hideIfEmpty={false} />);
  expect(screen.getByText('Workshop')).toBeTruthy();
  expect(screen.getByText('Shared tools')).toBeTruthy();
  expect(screen.getByText('No resources')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'actions.openGroupSettings' })).toBeNull();
});
it('passes filters and pagination to the query and opens a selected resource', () => {
  state.resources = [{ id: 9, name: 'Laser cutter' }];
  state.total = 21;
  render(
    <ResourceGroupCard
      groupId={3}
      hideIfEmpty
      filter={{ search: ' laser ', onlyInUseByMe: true, onlyWithPermissions: true }}
    />,
  );
  expect(state.query).toHaveBeenLastCalledWith({
    query: {
      groupId: 3,
      search: 'laser',
      onlyInUseByMe: true,
      onlyWithPermissions: true,
      page: 1,
      limit: 10,
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Laser cutter' }));
  expect(state.navigate).toHaveBeenCalledWith('/resources/9');
  const next = screen.getByRole('button', { name: /next/i });
  fireEvent.click(next);
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 2 }) });
});
it('allows group introducers to open settings while keeping ungrouped resources separate', () => {
  state.introducer = true;
  const view = render(<ResourceGroupCard groupId={3} hideIfEmpty={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'actions.openGroupSettings' }));
  expect(state.navigate).toHaveBeenCalledWith('/resource-groups/3');
  view.rerender(<ResourceGroupCard groupId="none" hideIfEmpty={false} />);
  expect(screen.getByText('ungrouped')).toBeTruthy();
  expect(state.groupQuery).toHaveBeenLastCalledWith({ path: { id: 'none' } }, undefined, { enabled: false });
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ groupId: -1 }) });
  expect(screen.queryByRole('button', { name: 'actions.openGroupSettings' })).toBeNull();
});

it.each([
  ['search', { search: 'laser' }],
  ['"in use by me" filter', { onlyInUseByMe: true }],
  ['"with permissions" filter', { onlyWithPermissions: true }],
])('goes back to the first page of the matches when the %s changes', (_case, filter) => {
  state.resources = [{ id: 9, name: 'Laser cutter' }];
  state.total = 21;
  const unfiltered = { search: '', onlyInUseByMe: false, onlyWithPermissions: false };
  const view = render(<ResourceGroupCard groupId={3} hideIfEmpty />);
  fireEvent.click(screen.getByRole('button', { name: /next/i }));
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 2 }) });

  view.rerender(<ResourceGroupCard groupId={3} hideIfEmpty filter={{ ...unfiltered, ...filter }} />);
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ ...filter, page: 1, limit: 10 }) });

  // Paging works as before while the filter stays.
  fireEvent.click(screen.getByRole('button', { name: /next/i }));
  view.rerender(<ResourceGroupCard groupId={3} hideIfEmpty filter={{ ...unfiltered, ...filter }} />);
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 2 }) });
});
