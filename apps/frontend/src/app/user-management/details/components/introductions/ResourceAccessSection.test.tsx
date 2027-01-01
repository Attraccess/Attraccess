import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  useResourceGroupIntroductionsGetHistoryKey,
  useResourceGroupIntroductionsGetManyKey,
  useResourceIntroductionsGetHistoryKey,
  useResourceIntroductionsGetManyKey,
  useResourceIntroductionsGetPeopleKey,
  UseUserResourceAccessGetKeyFn,
} from '@attraccess/react-query-client';
import { ResourceAccessSection } from './ResourceAccessSection';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  access: undefined as unknown,
  grantResource: vi.fn(),
  grantGroup: vi.fn(),
  revokeResource: vi.fn(),
  revokeGroup: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  wide: true,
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
vi.mock('../../../../../hooks/useIsDesktop', () => ({ useMinWidth: () => state.wide, useIsDesktop: () => state.wide }));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));

function Location() {
  return <output data-testid="location">{useLocation().search}</output>;
}

function tree(path: string, queryClient: QueryClient) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Location />
        <ResourceAccessSection userId={7} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}
const show = (path = '/users/7', queryClient = new QueryClient()) => render(tree(path, queryClient));

beforeEach(() => {
  vi.clearAllMocks();
  state.permissions = ['resources.access.manage'];
  state.access = access();
  state.wide = true;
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
  expect(screen.getByText(/Because of the role Keeper\./)).toBeTruthy();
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
  // One message for what worked and one naming what did not, however many were chosen.
  await waitFor(() => expect(state.success).toHaveBeenCalledTimes(1));
  expect(state.success).toHaveBeenCalledWith({ title: '2 introductions granted' });
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ description: 'Saw: offline' }));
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

it('says that an introducer or maintainer without introductions may still use some resources', () => {
  state.access = {
    mayUseEveryResource: false,
    groups: [],
    resources: [resource(11, 'Laser', { isMaintainer: true }), resource(12, 'Drill')],
  };
  show();
  expect(byCy('user-access-empty')).toHaveTextContent('Ada may use some resources as introducer or maintainer');
  expect(byCy('user-access-empty')).not.toHaveTextContent('Ada cannot start a session on any resource');
});

it.each([true, false])(
  'keeps history and revoking of a group where only one resource is due (wide: %s)',
  async (wide) => {
    state.wide = wide;
    const due = { ...inWood, introduction: given(true), isRetrainingDue: true };
    state.access = { ...access(), resources: [resource(12, 'Drill', due)] };
    show();
    expect(byCy('user-access-group-21')).toHaveTextContent('Retraining due');
    expect(byCy('user-access-renew-group-21')).toBeNull();
    if (!wide) openGroup(21);
    fireEvent.click(await openMenu('group-21', 'Revoke introduction'));
    fireEvent.click(await waitFor(() => byCy('user-introduction-revoke-confirm') ?? Promise.reject()));
    await waitFor(() => expect(state.revokeGroup).toHaveBeenCalledTimes(1));
  },
);

it('renews the group, not the resource, when the introduction through the group is due', async () => {
  const due = { groupIds: [21], groupIntroductions: [{ groupId: 21, ...given(true) }], isRetrainingDue: true };
  state.access = {
    mayUseEveryResource: false,
    groups: [{ id: 21, name: 'Wood', introduction: given(true) }],
    resources: [resource(12, 'Drill', due)],
  };
  show('/users/7?introductions.q=drill');
  fireEvent.click(byCy('user-access-renew-resource-12'));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent(
    'The introduction to the group Wood is granted again',
  );
  fireEvent.click(byCy('user-introduction-grant-confirm'));
  await waitFor(() =>
    expect(state.grantGroup).toHaveBeenCalledWith({
      path: { groupId: 21, userId: 7 },
      body: { comment: undefined },
    }),
  );
  expect(state.grantResource).not.toHaveBeenCalled();
});

it('does not offer to renew an introduction of a group the viewer may not see, and says who can', () => {
  const due = { groupIntroductions: [{ groupId: null, ...given(true) }], isRetrainingDue: true, isBlocked: true };
  state.access = { mayUseEveryResource: false, groups: [], resources: [resource(12, 'Drill', due)] };
  show('/users/7?introductions.q=drill');
  expect(byCy('user-access-renew-resource-12')).toBeNull();
  expect(byCy('user-access-resource-12')).toHaveTextContent('Introduced through a group since');
  expect(byCy('user-access-resource-12')).toHaveTextContent('belongs to a group you cannot see');
});

it.each([
  ['directly', { introduction: given() }, 'Introduced directly since', null],
  ['revoked', { introduction: { ...given(), isGranted: false } }, 'Not introduced: revoked on', 'grant'],
  ['not at all', {}, 'Not introduced yet.', 'grant'],
  ['as introducer', { isIntroducer: true }, 'May use it as introducer.', 'grant'],
  ['as maintainer', { isMaintainer: true }, 'May use it as maintainer.', 'grant'],
  ['due', { introduction: given(true), isRetrainingDue: true }, 'Sessions can still start.', 'renew'],
])('answers a search with the reason and the action that fits (%s)', (_name, over, reason, action) => {
  state.access = { mayUseEveryResource: false, groups: [], resources: [resource(12, 'Drill', over)] };
  show('/users/7?introductions.q=drill');
  expect(byCy('user-access-resource-12')).toHaveTextContent(reason);
  expect(byCy('user-access-grant-resource-12') !== null).toBe(action === 'grant');
  expect(byCy('user-access-renew-resource-12') !== null).toBe(action === 'renew');
});

it('filters by the status in the URL, also while searching, and says so when that hides everything', () => {
  const view = show('/users/7?introductions.status=retraining');
  expect(byCy('user-access-group-0')).toBeTruthy();
  expect(byCy('user-access-group-21')).toBeNull();
  view.unmount();
  show('/users/7?introductions.status=retraining&introductions.q=drill');
  expect(screen.getByText('No resource found in the groups with this status.')).toBeTruthy();
});

it('has the action of a group at the end of the opened group on a phone', () => {
  state.wide = false;
  show();
  expect(byCy('user-access-grant-group-22')).toBeNull();
  openGroup(22);
  expect(byCy('user-access-grant-group-22')).toBeTruthy();
});

it('refreshes this page, the people lists and the history after a change', async () => {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  show('/users/7', queryClient);
  fireEvent.click(byCy('user-access-grant-group-22'));
  await screen.findByRole('alertdialog');
  fireEvent.click(byCy('user-introduction-grant-confirm'));
  await waitFor(() => expect(state.success).toHaveBeenCalledWith({ title: 'Introduction granted' }));
  const keys = invalidate.mock.calls.map(([filter]) => JSON.stringify(filter?.queryKey));
  expect(keys).toContain(JSON.stringify(UseUserResourceAccessGetKeyFn({ path: { userId: 7 } })));
  for (const key of [
    useResourceIntroductionsGetManyKey,
    useResourceIntroductionsGetPeopleKey,
    useResourceIntroductionsGetHistoryKey,
    useResourceGroupIntroductionsGetManyKey,
    useResourceGroupIntroductionsGetHistoryKey,
  ]) {
    expect(keys).toContain(JSON.stringify([key]));
  }
});

it('says why a change failed and refreshes nothing', async () => {
  state.grantGroup.mockRejectedValueOnce(new Error('offline'));
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  show('/users/7', queryClient);
  fireEvent.click(byCy('user-access-grant-group-22'));
  await screen.findByRole('alertdialog');
  fireEvent.click(byCy('user-introduction-grant-confirm'));
  await waitFor(() => expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ description: 'offline' })));
  expect(state.success).not.toHaveBeenCalled();
  expect(invalidate).not.toHaveBeenCalled();
});

it('moves the focus to the row when granting removed the button', async () => {
  const queryClient = new QueryClient();
  const view = show('/users/7?introductions.q=laser', queryClient);
  const button = byCy('user-access-grant-resource-11');
  button.focus();
  fireEvent.click(button);
  await screen.findByRole('alertdialog');
  fireEvent.click(byCy('user-introduction-grant-confirm'));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  state.access = { ...access(), resources: [resource(11, 'Laser', { introduction: given() })] };
  view.rerender(tree('/users/7?introductions.q=laser', queryClient));
  expect(byCy('user-access-grant-resource-11')).toBeNull();
  await waitFor(() => expect(screen.getByRole('link', { name: 'Laser' })).toHaveFocus(), { timeout: 2000 });
});

it('moves the focus to the next row when the filter hides the one that was renewed', async () => {
  const group = (id: number, name: string, isDue: boolean) => ({ id, name, introduction: given(isDue) });
  const member = (id: number, name: string, groupId: number, isDue: boolean) =>
    resource(id, name, {
      groupIds: [groupId],
      groupIntroductions: [{ groupId, ...given(isDue) }],
      isRetrainingDue: isDue,
    });
  const both = (isWoodDue: boolean) => ({
    mayUseEveryResource: false,
    groups: [group(21, 'Wood', isWoodDue), group(22, 'Metal', true)],
    resources: [member(12, 'Drill', 21, isWoodDue), member(13, 'Saw', 22, true)],
  });
  state.access = both(true);
  const queryClient = new QueryClient();
  const path = '/users/7?introductions.status=retraining';
  const view = show(path, queryClient);
  const button = byCy('user-access-renew-group-21');
  button.focus();
  fireEvent.click(button);
  await screen.findByRole('alertdialog');
  fireEvent.click(byCy('user-introduction-grant-confirm'));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  state.access = both(false);
  view.rerender(tree(path, queryClient));
  expect(byCy('user-access-group-21')).toBeNull();
  await waitFor(() => expect(byCy('user-access-group-22')).toContainElement(document.activeElement as HTMLElement), {
    timeout: 2000,
  });
});
