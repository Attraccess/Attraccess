import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HeroUIRouter } from '../../test-utils/HeroUIRouter';
import { UserManagementPage } from './index';
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
const state = vi.hoisted(() => ({
  query: vi.fn(),
  refetch: vi.fn(),
  rows: [] as unknown[],
  total: 0,
  status: 'success' as 'pending' | 'error' | 'retrying' | 'success',
  // One object, as TanStack Query keeps the same error between renders.
  loadError: new Error('offline'),
}));
const roles = [
  { id: 2, key: 'operator', name: 'Operators' },
  { id: 3, key: 'admin', name: 'Admins' },
];
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key }),
    AttraccessUser: ({ user }: { user: { username: string } }) => <span>{user.username}</span>,
  }))()),
}));
vi.mock('../../hooks/useRbacCatalogTranslations', () => ({
  useRbacCatalogTranslations: () => ({ roleName: (role: { name: string }) => role.name }),
}));
vi.mock('./invite-user-modal', () => ({
  InviteUserModal: ({ children }: { children: (open: () => void) => ReactNode }) => children(() => undefined),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useListRoles: () => ({ data: roles }),
  useGetLicenseInformation: () => ({ data: { valid: true, modules: ['sso'] } }),
  useGetAllSsoProviders: () => ({ data: [{ id: 8, name: 'Organization login' }] }),
  useFindMany: (query: unknown) => {
    state.query(query);
    if (state.status === 'pending')
      return { data: undefined, isFetched: false, isPending: true, refetch: state.refetch };
    // TanStack Query puts a query without data back to pending and clears its error while it refetches.
    if (state.status === 'retrying')
      return { data: undefined, isFetched: true, isPending: true, isFetching: true, refetch: state.refetch };
    if (state.status === 'error') {
      return {
        data: undefined,
        isFetched: true,
        isPending: false,
        error: state.loadError,
        refetch: state.refetch,
      };
    }
    return {
      data: { data: state.rows, total: state.total },
      isFetched: true,
      isPending: false,
      refetch: state.refetch,
    };
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.rows = [];
  state.total = 0;
  state.status = 'success';
});
afterEach(cleanup);
function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}
function tree(search = '') {
  return (
    <MemoryRouter initialEntries={['/users' + search]}>
      <HeroUIRouter>
        <UserManagementPage />
        <Location />
      </HeroUIRouter>
    </MemoryRouter>
  );
}
function mount(search = '') {
  return render(tree(search));
}
it('restores role, email and SSO filters from the URL and removes only the selected category', () => {
  mount('?q=alex&roleId=2&roleId=invalid&roleMatch=all&emailVerified=false&ssoProviderId=8');
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({
      search: 'alex',
      roleIds: [2],
      roleMatch: 'all',
      emailVerified: false,
      ssoProviderIds: [8],
      includeRoles: true,
    }),
  });
  const group = screen.getByRole('group', { name: 'filters.role' });
  fireEvent.click(within(group).getByRole('button', { name: 'filters.remove' }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ roleIds: [], roleMatch: 'any', emailVerified: false, ssoProviderIds: [8] }),
  });
  expect(screen.getByTestId('location').textContent).not.toContain('roleId');
});
it('preserves exclusion filters and resets pagination when the search changes', async () => {
  state.total = 21;
  mount('?excludeRoleId=3&roleOperator=none&excludeSsoProviderId=8&ssoProviderOperator=none&hasSsoProvider=true');
  fireEvent.click(screen.getByRole('button', { name: /next/i }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ page: 2, excludeRoleIds: [3], excludeSsoProviderIds: [8], hasSsoProvider: true }),
  });
  fireEvent.change(screen.getByLabelText('table.inputs.search'), { target: { value: ' new search ' } });
  await waitFor(() =>
    expect(state.query).toHaveBeenLastCalledWith({
      query: expect.objectContaining({
        page: 1,
        search: 'new search',
        excludeRoleIds: [3],
        excludeSsoProviderIds: [8],
      }),
    }),
  );
});
it('sorts across all pages by the pressed column header', async () => {
  state.total = 21;
  mount('?roleId=2');
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ sortBy: 'name', sortDirection: 'asc' }),
  });
  fireEvent.click(screen.getByRole('button', { name: /next/i }));

  await userEvent.click(screen.getByRole('columnheader', { name: /table\.columns\.id/ }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ page: 1, sortBy: 'id', sortDirection: 'asc', roleIds: [2] }),
  });
  await userEvent.click(screen.getByRole('columnheader', { name: /table\.columns\.id/ }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ page: 1, sortBy: 'id', sortDirection: 'desc', roleIds: [2] }),
  });
  expect(screen.getByTestId('location').textContent).toBe('/users?roleId=2&sort=id%3Adesc');
});
it('does not sort by the icon-only email verification column', async () => {
  mount('?sort=isEmailVerified:asc');
  // An unknown sort falls back to the default order.
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ sortBy: 'name', sortDirection: 'asc' }),
  });
  const header = screen.getByRole('columnheader', { name: /table\.columns\.isEmailVerified/ });
  expect(header).not.toHaveAttribute('aria-sort');
  expect(screen.getByRole('columnheader', { name: /table\.columns\.id/ })).toHaveAttribute('aria-sort', 'none');
  const requests = state.query.mock.calls.length;
  await userEvent.click(header);
  expect(state.query.mock.calls.slice(requests)).not.toContainEqual([
    { query: expect.objectContaining({ sortBy: 'isEmailVerified' }) },
  ]);
});
it('renders elevated roles once, omits default roles, and supports user navigation', () => {
  state.rows = [
    {
      id: 7,
      username: 'alex',
      isEmailVerified: true,
      externalIdentifier: 'staff-7',
      userRoles: [{ role: roles[1] }, { role: roles[1] }, { role: { id: 1, key: 'user', name: 'User' } }],
      authenticationDetails: [
        { providerId: 8, providerType: 'OIDC', ssoSubject: 'abc' },
        { providerId: 99, providerType: 'SAML' },
      ],
    },
  ];
  state.total = 1;
  const { container } = mount('?assignRoleId=3');
  expect(container.querySelectorAll('[data-cy="user-role-chip-admin"]')).toHaveLength(1);
  expect(container.querySelector('[data-cy="user-role-chip-user"]')).toBeNull();
  const row = screen.getByRole('row', { name: /alex/ });
  row.focus();
  fireEvent.keyDown(row, { key: 'Enter', code: 'Enter' });
  fireEvent.keyUp(row, { key: 'Enter', code: 'Enter' });
  expect(screen.getByTestId('location').textContent).toBe('/users/7?assignRoleId=3');
});
it('marks disabled users in the list', () => {
  state.rows = [
    { id: 7, username: 'alex', isEmailVerified: true, isDisabled: true, userRoles: [], authenticationDetails: [] },
    { id: 8, username: 'kim', isEmailVerified: true, isDisabled: false, userRoles: [], authenticationDetails: [] },
  ];
  state.total = 2;
  const { container } = mount();
  expect(container.querySelector('[data-cy="user-disabled-chip-7"]')).toHaveTextContent('table.disabled');
  expect(container.querySelector('[data-cy="user-disabled-chip-8"]')).toBeNull();
});
it('starts assigning a role from an empty filtered list without retaining membership filters', () => {
  mount('?roleId=3&q=nobody');
  fireEvent.click(screen.getByRole('button', { name: 'empty.assignRole' }));
  expect(screen.getByTestId('location').textContent).toBe('/users?assignRoleId=3');
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ roleIds: [], search: '' }) });
});
it('opens the mobile role chooser and applies selected memberships to the URL', async () => {
  const { container } = mount('?filter=role');
  const trigger = container.querySelector('[data-cy="user-management-role-filter-drawer-trigger"]');
  if (!trigger) throw new Error('Missing mobile filter trigger');
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('option', { name: 'Operators' }));
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ roleIds: [2] }) });
  fireEvent.click(within(dialog).getByRole('button', { name: 'filters.done' }));
  expect(screen.getByTestId('location').textContent).toContain('roleId=2');
});
it('switches role matching from inclusion to exclusion without losing selected roles', async () => {
  mount('?roleId=2&roleId=3');
  fireEvent.click(screen.getByRole('button', { name: /filters.roleMatch/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'filters.isNoneOf' }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ roleIds: [], excludeRoleIds: [2, 3] }),
  });
  fireEvent.click(screen.getByRole('button', { name: /filters.roleMatch/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'filters.isAllOf' }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ roleIds: [2, 3], excludeRoleIds: [], roleMatch: 'all' }),
  });
});
it('treats excluding users without SSO as requiring an SSO provider', async () => {
  const { container } = mount('?filter=ssoProvider');
  const trigger = container.querySelector('[data-cy="user-management-sso-provider-filter-drawer-trigger"]');
  if (!trigger) throw new Error('Missing mobile SSO filter trigger');
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('option', { name: 'filters.none' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'filters.done' }));
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ ssoProviderNone: true }) });
  fireEvent.click(screen.getByRole('button', { name: /filters.ssoProviderMatch/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'filters.isNoneOf' }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ ssoProviderNone: undefined, hasSsoProvider: true }),
  });
});
it('shows a loading indicator instead of "No entries found" while the first page loads (ATT-1337)', () => {
  state.status = 'pending';
  mount();
  expect(screen.getByRole('progressbar', { name: 'table.loading' })).toBeInTheDocument();
  expect(screen.queryByText('No entries found')).not.toBeInTheDocument();
});
it('keeps the empty messages for a loaded empty result', () => {
  const view = mount();
  expect(screen.getByText('No entries found')).toBeInTheDocument();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  view.unmount();

  // A filter that matches nobody is a "no match", cleared together with the search like in every table.
  mount('?roleId=3&q=ada');
  expect(screen.getByText('No entries match your search and filters')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
  expect(screen.getByTestId('location').textContent).toBe('/users');
  cleanup();

  // The role filter alone also counts, and clearing it keeps the role being assigned.
  mount('?roleId=3&assignRoleId=3');
  expect(screen.getByText('No entries match your filters')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByTestId('location').textContent).toBe('/users?assignRoleId=3');
});
it('offers a retry instead of the empty message when loading failed', () => {
  state.status = 'error';
  mount();
  expect(screen.getByText('table.loadError.title')).toBeInTheDocument();
  expect(screen.queryByText('No entries found')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refetch).toHaveBeenCalledTimes(1);
});
it('keeps the load error, with Retry busy, while the retry runs', () => {
  state.status = 'error';
  const view = mount();
  state.status = 'retrying';
  view.rerender(tree());
  expect(screen.getByText('table.loadError.title')).toBeInTheDocument();
  expect(screen.queryByRole('progressbar', { name: 'table.loading' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
});
it('nests no button inside another button and adds a filter from the "Add filter" trigger (ATT-1331)', async () => {
  const { container } = mount();
  expect(container.querySelector('button button')).toBeNull();
  const trigger = screen.getByRole('button', { name: 'filters.add' });
  expect(trigger).toHaveTextContent('filters.add');
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'filters.emailVerified' }));
  expect(screen.getByRole('group', { name: 'filters.emailVerified' })).toBeInTheDocument();
  expect(screen.getByTestId('location').textContent).toContain('filter=emailVerified');
  expect(container.querySelector('button button')).toBeNull();
});
