import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceAccessSection } from './ResourceAccessSection';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  access: undefined as unknown,
  grantResource: vi.fn(),
  grantGroup: vi.fn(),
  revokeResource: vi.fn(),
  revokeGroup: vi.fn(),
}));

const given = (isRetrainingDue = false) => ({ isGranted: true, changedAt: '2030-01-02T00:00:00Z', isRetrainingDue });
const resource = (id: number, name: string, over: object = {}) => ({
  id,
  name,
  groupIds: [] as number[],
  introduction: null,
  groupIntroductions: [],
  isIntroducer: false,
  isMaintainer: false,
  isRetrainingDue: false,
  isBlocked: false,
  ...over,
});
const inWood = { groupIds: [21], groupIntroductions: [{ groupId: 21, ...given() }] };
const access = () => ({
  mayUseEveryResource: false,
  groups: [
    { id: 21, name: 'Wood', introduction: given() },
    { id: 22, name: 'Metal', introduction: null },
  ],
  resources: [
    resource(11, 'Laser', {
      introduction: { isGranted: false, changedAt: '2030-01-01T00:00:00Z', isRetrainingDue: false },
    }),
    resource(12, 'Drill', inWood),
    resource(13, 'Saw', inWood),
    resource(14, 'Lathe', { introduction: given(true), isRetrainingDue: true, isBlocked: true }),
    resource(15, 'Mill', { introduction: given() }),
  ],
});

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useUserResourceAccessGet: () => ({ data: state.access, isLoading: false }),
  useGetOneUserById: () => ({ data: { id: 7, username: 'ada', firstName: 'Ada' } }),
  useListRoles: (_options: unknown, _key: unknown, query: { enabled: boolean }) => ({
    data: query.enabled
      ? [{ id: 3, key: 'custom', name: 'Keeper', rolePermissions: [{ permissionKey: 'resources.update' }] }]
      : undefined,
  }),
  useGetUserRoleAssignments: () => ({ data: [{ roleId: 3 }] }),
  useResourceGroupsGetMany: () => ({
    data: [
      { id: 21, name: 'Wood' },
      { id: 22, name: 'Metal' },
    ],
  }),
  useGetAllResources: () => ({
    data: {
      data: [
        { id: 12, name: 'Drill' },
        { id: 13, name: 'Saw' },
        { id: 14, name: 'Lathe' },
        { id: 15, name: 'Mill' },
      ],
    },
  }),
  useResourceIntroductionsGrant: () => ({ mutateAsync: state.grantResource }),
  useResourceGroupIntroductionsGrant: () => ({ mutateAsync: state.grantGroup }),
  useResourceIntroductionsRevoke: () => ({ mutateAsync: state.revokeResource }),
  useResourceGroupIntroductionsRevoke: () => ({ mutateAsync: state.revokeGroup }),
}));
vi.mock('../../../../../hooks/useIsDesktop', () => ({ useMinWidth: () => true, useIsDesktop: () => true }));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

function Location() {
  return <output data-testid="location">{useLocation().search}</output>;
}

function show(path = '/users/7') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Location />
        <ResourceAccessSection userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.permissions = ['resources.access.manage'];
  state.access = access();
});
afterEach(cleanup);

const byCy = (id: string) => document.querySelector(`[data-cy="${id}"]`) as HTMLElement;
const openGroup = (id: number) => fireEvent.click(within(byCy(`user-access-group-${id}`)).getAllByRole('button')[0]);
const openMenu = async (id: string, action: string) => {
  fireEvent.click(byCy(`user-introduction-menu-${id}`));
  return screen.findByRole('menuitem', { name: action });
};

it('counts the introduced resources and lists the groups with their state, collapsed', () => {
  show();
  expect(screen.getByRole('heading', { name: 'What may Ada use?' })).toBeTruthy();
  expect(byCy('user-access-count')).toHaveTextContent('Introduced to 4 of 5 resources');
  expect(byCy('user-access-group-21')).toHaveTextContent(/Wood.*Whole group.*2 of 2/);
  expect(byCy('user-access-group-22')).toHaveTextContent(/Metal.*None.*0 of 0/);
  expect(byCy('user-access-group-0')).toHaveTextContent(/Not in a group.*Retraining due.*2 of 3/);
  expect(screen.queryByRole('link', { name: 'Drill' })).toBeNull();
});

it('shows the resources of an opened group, with what is missing or due', () => {
  show();
  openGroup(0);
  expect(screen.getByRole('link', { name: 'Lathe' })).toHaveAttribute('href', '/resources/14');
  expect(byCy('user-access-resource-14')).toHaveTextContent('Retraining due');
  expect(byCy('user-access-resource-15')).not.toHaveTextContent('Retraining due');
  expect(byCy('user-access-resource-11')).toHaveTextContent(/Revoked on/);
  expect(byCy('user-access-grant-resource-11')).toBeTruthy();
  expect(byCy('user-access-renew-resource-14')).toBeTruthy();
});

it('says why a searched resource may be used, finds it by group name, and keeps the search in the URL', async () => {
  show('/users/7?introductions.q=wood');
  expect(byCy('user-access-resource-12')).toHaveTextContent('Introduced through the group Wood since');
  expect(byCy('user-access-resource-11')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'lathe' } });
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('introductions.q=lathe'));
  expect(byCy('user-access-resource-14')).toHaveTextContent('No session can start until it is renewed.');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing' } });
  expect(await screen.findByText('No resource found.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(byCy('user-access-group-21')).toBeTruthy();
});

it('shows ten groups a page and keeps the page in the URL', () => {
  state.access = {
    mayUseEveryResource: false,
    groups: Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      name: `Group ${String(index + 1).padStart(2, '0')}`,
      introduction: null,
    })),
    resources: [resource(1, 'Saw', { groupIds: [1] })],
  };
  show('/users/7?introductions.page=2');
  expect(byCy('user-access-group-11')).toBeTruthy();
  expect(byCy('user-access-group-1')).toBeNull();
});

it('offers granting once when there is nothing yet', () => {
  state.access = { mayUseEveryResource: false, groups: [], resources: [resource(11, 'Laser')] };
  show();
  expect(screen.getByText('No introductions yet')).toBeTruthy();
  expect(byCy('user-access-empty')).toHaveTextContent('Ada cannot start a session');
  expect(screen.getAllByRole('button', { name: 'Grant introductions' })).toHaveLength(1);
});

it('says that a user who may change resources needs no introduction, naming the role only with role access', () => {
  state.access = { mayUseEveryResource: true, groups: [], resources: [resource(11, 'Laser')] };
  const view = show();
  expect(screen.getByText('Ada may use every resource without an introduction')).toBeTruthy();
  expect(screen.queryByText(/Keeper/)).toBeNull();
  expect(byCy('user-access-empty')).toBeNull();
  view.unmount();
  state.permissions = ['resources.access.manage', 'users.roles.manage'];
  show();
  expect(screen.getByText('Because of the role: Keeper')).toBeTruthy();
});

it('only shows the history to someone who may not manage access', async () => {
  state.permissions = ['resources.update'];
  show();
  expect(screen.queryByRole('button', { name: 'Grant introductions' })).toBeNull();
  expect(byCy('user-access-grant-group-22')).toBeNull();
  await openMenu('group-21', 'View history');
  expect(screen.getAllByRole('menuitem')).toHaveLength(1);
});

it('renews a due introduction of a single resource after a confirmation', async () => {
  show();
  openGroup(0);
  fireEvent.click(byCy('user-access-renew-resource-14'));
  await screen.findByRole('alertdialog');
  expect(state.grantResource).not.toHaveBeenCalled();
  fireEvent.click(byCy('user-introduction-grant-confirm'));
  await waitFor(() =>
    expect(state.grantResource).toHaveBeenCalledWith({
      path: { resourceId: 14, userId: 7 },
      body: { comment: undefined },
    }),
  );
});

it('grants a whole group after a confirmation with an optional comment', async () => {
  show();
  fireEvent.click(byCy('user-access-grant-group-22'));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Safety day' } });
  fireEvent.click(byCy('user-introduction-grant-confirm'));
  await waitFor(() =>
    expect(state.grantGroup).toHaveBeenCalledWith({
      path: { groupId: 22, userId: 7 },
      body: { comment: 'Safety day' },
    }),
  );
});

it('revokes a group introduction with the comment', async () => {
  show();
  fireEvent.click(await openMenu('group-21', 'Revoke introduction'));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Left the workshop' } });
  fireEvent.click(byCy('user-introduction-revoke-confirm'));
  await waitFor(() =>
    expect(state.revokeGroup).toHaveBeenCalledWith({
      path: { groupId: 21, userId: 7 },
      body: { comment: 'Left the workshop' },
    }),
  );
  expect(state.revokeResource).not.toHaveBeenCalled();
});

it('grants groups and single resources together, and keeps only what failed for another try', async () => {
  state.grantResource.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Grant introductions' }));
  const introduced = await screen.findByRole('option', { name: /Wood/ });
  expect(introduced.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('option', { name: /Metal/ }));
  // Granting a current introduction again would only restart its retraining period. Where it is due, that is the point.
  expect(screen.getByRole('option', { name: /Mill/ }).getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('option', { name: /Lathe/ }).getAttribute('aria-disabled')).not.toBe('true');
  fireEvent.click(screen.getByRole('option', { name: /Drill/ }));
  fireEvent.click(screen.getByRole('option', { name: /Saw/ }));
  const submit = () => fireEvent.click(document.querySelector('[data-cy="grant-introductions-submit"]') as Element);
  submit();

  await waitFor(() => expect(state.grantResource).toHaveBeenCalledTimes(2));
  expect(state.grantGroup).toHaveBeenCalledWith({ path: { groupId: 22, userId: 7 }, body: { comment: undefined } });
  await waitFor(() =>
    expect(document.querySelector('[data-cy="grant-introductions-submit"]')?.getAttribute('data-pending')).toBeNull(),
  );

  submit();
  await waitFor(() => expect(state.grantResource).toHaveBeenCalledTimes(3));
  expect(state.grantResource).toHaveBeenLastCalledWith({
    path: { resourceId: 13, userId: 7 },
    body: { comment: undefined },
  });
  expect(state.grantGroup).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('option', { name: /Metal/ })).toBeNull());
});

it('asks to grant, not to renew, when a revoked introduction is granted again', async () => {
  show();
  openGroup(0);
  fireEvent.click(await openMenu('resource-11', 'Re-grant introduction'));
  expect(await screen.findByText('Grant introduction?')).toBeTruthy();
  expect(screen.queryByText('Renew introduction?')).toBeNull();
});

it('opens and closes a group from the Show button, which stays in place', () => {
  show();
  const group = () => within(byCy('user-access-group-0'));
  fireEvent.click(group().getByRole('button', { name: 'Show: Not in a group' }));
  expect(screen.getByRole('link', { name: 'Lathe' })).toBeTruthy();
  fireEvent.click(group().getByRole('button', { name: 'Hide: Not in a group' }));
  expect(screen.queryByRole('link', { name: 'Lathe' })).toBeNull();
});

it('names the group of a found resource', () => {
  show('/users/7?introductions.q=a');
  expect(byCy('user-access-resource-13')).toHaveTextContent('SawWood');
  expect(byCy('user-access-resource-14')).toHaveTextContent('LatheNot in a group');
});
