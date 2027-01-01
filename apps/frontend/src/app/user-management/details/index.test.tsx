import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ApiError, AuthenticationType, SsoProviderType } from '@attraccess/react-query-client';
import { UserManagementDetailsPage } from './index';
const state = vi.hoisted(() => ({
  license: { valid: true, modules: ['sso', 'attractap'] } as { valid: boolean; modules: string[] } | undefined,
  user: undefined as Record<string, unknown> | undefined,
  me: 1,
  manageCards: false,
  canReport: false,
  wide: true,
  granted: [] as string[],
  lockedUntil: null as string | null,
  cards: [] as { isActive: boolean }[],
  recovery: undefined as Record<string, unknown> | undefined,
  roles: [] as { id: number; key: string; name: string }[],
  assignments: [] as { roleId: number }[],
  providers: [] as Record<string, unknown>[],
  ssoLink: undefined as Record<string, unknown> | undefined,
  ssoLinkFailed: false,
  ssoLinkFetching: false,
  refetchSsoLink: vi.fn(),
  recoveryFailed: false,
  refetchRecovery: vi.fn(),
  /** The requests the page switched off or on, by name. */
  enabled: {} as Record<string, boolean | undefined>,
  disconnect: vi.fn(),
  loading: false,
  userLoading: false,
  userFetching: false,
  userError: undefined as unknown,
  refetchUser: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  options: {} as { onSuccess: () => void; onError: (e: unknown) => void },
  roleEditor: undefined as { preselectedRoleId?: number; onClose: () => void } | undefined,
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetOneUserById: () => ({
    data: state.user,
    isPending: state.userLoading,
    isFetching: state.userFetching,
    error: state.userError,
    refetch: state.refetchUser,
  }),
  useGetLicenseInformation: () => ({ data: state.license }),
  useGetAllSsoProviders: () => ({ data: state.providers }),
  useGetUserSsoLink: () => ({
    data: state.ssoLink,
    isError: state.ssoLinkFailed,
    isFetching: state.ssoLinkFetching,
    refetch: state.refetchSsoLink,
  }),
  useDisconnectUserSso: () => ({ mutateAsync: state.disconnect, isPending: false }),
  useListRoles: (_o: unknown, _k: unknown, query?: { enabled?: boolean }) => {
    state.enabled.roles = query?.enabled;
    return { data: state.loading ? undefined : state.roles, isLoading: state.loading };
  },
  useGetUserLockout: (_o: unknown, _k: unknown, query?: { enabled?: boolean }) => {
    state.enabled.lockout = query?.enabled;
    return { data: { lockedUntil: state.lockedUntil } };
  },
  useGetAllCards: (_o: unknown, _k: unknown, query?: { enabled?: boolean }) => {
    state.enabled.cards = query?.enabled;
    return { data: state.cards };
  },
  useGetUserTwoFactorRecovery: (_o: unknown, _k: unknown, query?: { enabled?: boolean }) => {
    state.enabled.recovery = query?.enabled;
    return {
      data: state.recovery,
      error: state.recoveryFailed ? 'offline' : null,
      refetch: state.refetchRecovery,
    };
  },
  useSetUserDisabled: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useGetUserRoleAssignments: (_o: unknown, _k: unknown, query?: { enabled?: boolean }) => {
    state.enabled.assignments = query?.enabled;
    return { data: state.assignments };
  },
  useDeleteUser: (_mutationKey: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutateAsync: state.remove, isPending: false };
  },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
  }))()),
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: state.me },
    hasPermission: (permission: string) =>
      permission === 'resources.reports.export'
        ? state.canReport
        : state.granted.includes(permission) ||
          (state.manageCards &&
            ['users.update', 'users.delete', 'users.rfid-cards.manage', 'users.two-factor.reset'].includes(permission)),
  }),
}));
vi.mock('../../../hooks/useIsDesktop', () => ({
  useMinWidth: () => state.wide,
  useIsDesktop: () => state.wide,
}));
vi.mock('../../../hooks/useRbacCatalogTranslations', () => ({
  useRbacCatalogTranslations: () => ({
    roleName: (role: { name: string }) => `translated ${role.name}`,
    permissionLabel: (p: { label: string }) => p.label,
    permissionDescription: (p: { description: string }) => p.description,
    permissionCategory: (category: string, p?: { categoryLabel?: string }) => p?.categoryLabel ?? category,
  }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, warning: state.warning, apiError: state.error }),
}));
vi.mock('./components/roles/RoleEditorDrawer', () => ({
  RoleEditorDrawer: (props: NonNullable<typeof state.roleEditor>) => {
    state.roleEditor = props;
    return <div role="dialog">Role editor</div>;
  },
}));
vi.mock('./components/AccountLockoutNotice', () => ({
  AccountLockoutNotice: ({ userId }: { userId: number }) => <div>Account lock {userId}</div>,
}));
vi.mock('./components/setPasswordForm', () => ({ SetPasswordForm: () => <div>Password editor</div> }));
vi.mock('./components/changeUsername', () => ({ ChangeUsernameForm: () => <div>Username editor</div> }));
vi.mock('./components/changeName', () => ({ ChangeNameForm: () => <div>Name editor</div> }));
vi.mock('./components/changeEmail', () => ({ ChangeEmailForm: () => <div>Email editor</div> }));
vi.mock('./components/introductions/ResourceAccessSection', () => ({
  ResourceAccessSection: ({ userId }: { userId: number }) => <div>Resource access {userId}</div>,
}));
vi.mock('./components/twoFactorRecovery', () => ({
  TwoFactorRecoverySection: ({ userId }: { userId: number }) => <div>Two-factor recovery {userId}</div>,
}));
vi.mock('../../not-found', () => ({ NotFound: () => <div>Not found</div> }));
function Location() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
function show(path = '/users/7') {
  return render(tree(path));
}
function tree(path = '/users/7') {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Location />
        <Routes>
          <Route path="/users/:id" element={<UserManagementDetailsPage />} />
          <Route path="/users" element={<div>User list</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    license: { valid: true, modules: ['sso', 'attractap'] },
    user: { id: 7, username: 'Ada', authenticationDetails: [] },
    me: 1,
    ssoLinkFailed: false,
    ssoLinkFetching: false,
    manageCards: false,
    canReport: false,
    wide: true,
    granted: ['users.roles.manage'],
    lockedUntil: null,
    cards: [],
    recovery: undefined,
    recoveryFailed: false,
    enabled: {},
    roleEditor: undefined,
    roles: [],
    assignments: [],
    providers: [],
    ssoLink: undefined,
    loading: false,
    userLoading: false,
    userFetching: false,
    userError: undefined,
  });
});
afterEach(cleanup);

const byCy = (id: string) => document.querySelector(`[data-cy="${id}"]`) as HTMLElement;
const click = (id: string) => fireEvent.click(byCy(id));
/** Opens the sheet behind "Disable or delete". */
const openAccount = () => {
  state.manageCards = true;
  show();
  click('user-topic-account');
};

it('rejects non-numeric routes and renders a pending user safely', () => {
  const view = show('/users/security');
  expect(screen.getByText('Not found')).toBeTruthy();
  view.unmount();
  state.user = undefined;
  state.userLoading = true;
  show();
  expect(byCy('user-details-sections')).toBeNull();
  expect(screen.getByLabelText('loading')).toBeTruthy();
  expect(screen.queryByText(/\(ID: /)).toBeNull();
  expect(screen.queryByRole('heading')).toBeNull();
});
it('shows "User not found" with a way back to the list for an unknown numeric id (ATT-1330)', () => {
  state.user = undefined;
  state.userError = new ApiError(
    { method: 'GET', url: '/api/users/9999' },
    { url: '/api/users/9999', ok: false, status: 404, statusText: 'Not Found', body: undefined },
    'Not Found',
  );
  show('/users/9999');
  expect(screen.getByRole('heading', { name: 'notFound.title' })).toBeTruthy();
  expect(screen.queryByText(/\(ID: /)).toBeNull();
  expect(byCy('user-details-sections')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'notFound.backToUsers' }));
  expect(screen.getByText('User list')).toBeTruthy();
});
it('offers a retry when the user could not be loaded for another reason', () => {
  state.user = undefined;
  state.userError = new TypeError('Failed to fetch');
  show();
  expect(screen.queryByText('notFound.title')).toBeNull();
  // The header carries the title once; the alert below it only explains the cause.
  expect(screen.getAllByText('loadError.title')).toHaveLength(1);
  expect(screen.getByText('loadError.description')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'loadError.retry' }));
  expect(state.refetchUser).toHaveBeenCalledTimes(1);
});
it('keeps "User not found" while a 404 user is fetched again', () => {
  state.user = undefined;
  state.userError = new ApiError(
    { method: 'GET', url: '/api/users/9999' },
    { url: '/api/users/9999', ok: false, status: 404, statusText: 'Not Found', body: undefined },
    'Not Found',
  );
  const view = show('/users/9999');
  // A focus refetch puts the query back to pending and clears its error while it runs.
  state.userError = undefined;
  state.userLoading = true;
  state.userFetching = true;
  view.rerender(tree('/users/9999'));
  expect(screen.getByRole('heading', { name: 'notFound.title' })).toBeTruthy();
  expect(screen.queryByText('loadError.description')).toBeNull();
  expect(screen.queryByLabelText('loading')).toBeNull();
});
it('keeps the load error, with Retry busy, while the retry runs', () => {
  state.user = undefined;
  state.userError = new TypeError('Failed to fetch');
  const view = show();
  // TanStack Query puts a query without data back to pending and clears its error while it refetches.
  state.userError = undefined;
  state.userLoading = true;
  state.userFetching = true;
  view.rerender(tree());
  expect(screen.getByText('loadError.description')).toBeTruthy();
  expect(screen.queryByLabelText('loading')).toBeNull();
  expect(screen.getByRole('button', { name: /loadError.retry/ })).toHaveAttribute('data-pending', 'true');
});
it('names the held roles and opens the editor with the role from the link, once', () => {
  state.roles = [
    { id: 1, key: 'user', name: 'User' },
    { id: 2, key: 'resource-manager', name: 'Resource Manager' },
    { id: 3, key: 'other', name: 'Other' },
  ];
  state.assignments = [{ roleId: 1 }, { roleId: 2 }];
  show('/users/7?assignRoleId=3');
  expect(state.roleEditor?.preselectedRoleId).toBe(3);
  // Gone at once: coming back to the page does not open it again, and closing it does not navigate.
  expect(screen.getByRole('status').textContent).toBe('/users/7');
  act(() => state.roleEditor?.onClose());
  expect(screen.queryByText('Role editor')).toBeNull();
  expect(screen.getByText('translated User, translated Resource Manager')).toBeTruthy();
  click('user-topic-roles-action');
  expect(state.roleEditor?.preselectedRoleId).toBeUndefined();
});

it('leaves the automatic User role out of the tile when there is another one', () => {
  state.wide = false;
  state.roles = [
    { id: 1, key: 'user', name: 'User' },
    { id: 2, key: 'resource-manager', name: 'Resource Manager' },
  ];
  state.assignments = [{ roleId: 1 }, { roleId: 2 }];
  show();
  expect(screen.getByText('translated Resource Manager')).toBeTruthy();
});

const topics = () => [...document.querySelectorAll('[data-cy^="user-topic-"]:not([data-cy$="-action"])')];

it('puts the most frequent tasks first on the tiles, and swaps the password for SSO when linked', () => {
  state.wide = false;
  state.manageCards = true;
  state.recovery = { totpEnabled: true, pendingRequest: null };
  const view = show();
  const ids = () => topics().map((node) => node.getAttribute('data-cy')?.replace('user-topic-', ''));
  expect(ids()).toEqual(['password', 'rfid-cards', 'roles', 'two-factor', 'profile', 'account']);
  view.unmount();
  state.user = {
    id: 7,
    username: 'Ada',
    authenticationDetails: [{ providerId: 3, providerType: SsoProviderType.OIDC }],
  };
  show();
  expect(ids()).toEqual(['sso', 'rfid-cards', 'roles', 'two-factor', 'profile', 'account']);
});

it('offers no task to someone who may only read users, and says which permission roles need', () => {
  state.granted = ['users.read'];
  show();
  expect(screen.getByText('roles.notAllowed')).toBeTruthy();
  expect(screen.getByText('password.notSet')).toBeTruthy();
  expect(screen.getByText('sso.notLinkedChip')).toBeTruthy();
  expect(byCy('user-topic-two-factor')).toBeNull();
  expect(byCy('user-topic-rfid-cards')).toBeNull();
  expect(byCy('user-topic-profile')).toBeNull();
  expect(byCy('user-topic-account')).toBeNull();
  expect(document.querySelector('[data-cy$="-action"]')).toBeNull();
  expect(screen.queryByText('Resource access 7')).toBeNull();
  // Nothing is asked for that the server would refuse.
  expect(state.enabled).toEqual({ roles: false, assignments: false, lockout: false, cards: false, recovery: false });
});

it.each(['resources.access.manage', 'resources.update'])('shows the resource access with %s', (permission) => {
  state.granted = [permission];
  show();
  expect(screen.getByText('Resource access 7')).toBeTruthy();
});

it('highlights a waiting two-factor recovery request and leads to it', () => {
  state.manageCards = true;
  state.recovery = { totpEnabled: true, pendingRequest: { id: 1 } };
  show();
  expect(screen.getByText('twoFactor.request')).toBeTruthy();
  click('user-topic-two-factor-action');
  expect(screen.getByText('Two-factor recovery 7')).toBeTruthy();
});

it('lists linked OIDC and SAML identities, tolerating missing providers and incomplete identities', () => {
  state.providers = [
    { id: 1, name: 'Corporate' },
    { id: 2, samlConfiguration: {} },
  ];
  state.user = {
    id: 7,
    username: 'Ada',
    authenticationDetails: [
      { providerId: 1, providerType: SsoProviderType.OIDC, ssoSubject: 'subject-1' },
      { providerId: 2, providerType: SsoProviderType.SAML, ssoSubject: 'subject-2' },
      { providerId: 99, providerType: SsoProviderType.OIDC },
      { ssoSubject: 'orphan' },
      { providerId: 1 },
      { type: AuthenticationType.LOCAL_PASSWORD },
    ],
  };
  show();
  click('user-topic-sso-details');
  expect(screen.getByText('Corporate (OIDC)')).toBeTruthy();
  expect(screen.getByText('Corporate')).toBeTruthy();
  expect(screen.getByText('OIDC #99')).toBeTruthy();
  expect(screen.getByText('orphan')).toBeTruthy();
});

it('neither disables nor deletes the own account, and says why', () => {
  state.manageCards = true;
  state.me = 7;
  show();
  expect(screen.getByText('account.ownAccount')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'account.disableOrDelete' })).toBeNull();
});

it('confirms deletion and returns to the list after success', async () => {
  openAccount();
  fireEvent.click(await screen.findByRole('button', { name: 'delete.actions.open' }));
  fireEvent.click(await screen.findByRole('button', { name: 'delete.actions.confirm' }));
  expect(state.remove).toHaveBeenCalledWith({ path: { id: 7 } });
  act(() => state.options.onSuccess());
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'delete.success.title' }));
  expect(screen.getByText('User list')).toBeTruthy();
});

it('reports deletion failures and lets the administrator cancel', async () => {
  openAccount();
  fireEvent.click(await screen.findByRole('button', { name: 'delete.actions.open' }));
  const error = new Error('Denied');
  act(() => state.options.onError(error));
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ error, baseTranslationKey: 'apiErrors' }));
  fireEvent.click(await screen.findByRole('button', { name: 'delete.actions.cancel' }));
  expect(state.remove).not.toHaveBeenCalled();
});

it.each([
  ['an invalid key that lists attractap', { valid: false, modules: ['attractap'] }],
  ['a failed license load', undefined],
  ['a valid key without attractap', { valid: true, modules: ['sso'] }],
])('hides the RFID cards for %s', (_name, license) => {
  state.manageCards = true;
  state.license = license;
  show();
  expect(byCy('user-topic-rfid-cards')).toBeNull();
});

it('counts the active RFID cards only with the dedicated permission, and opens them', () => {
  const view = show();
  expect(byCy('user-topic-rfid-cards')).toBeNull();
  view.unmount();
  state.manageCards = true;
  state.cards = [{ isActive: true }, { isActive: false }];
  show();
  expect(screen.getByText('rfidCards.active')).toBeTruthy();
  click('user-topic-rfid-cards-action');
  expect(screen.getByText('/users/7/rfid-cards')).toBeInTheDocument();
});

it('shows the external ID only when the user has one', () => {
  const view = show();
  expect(screen.queryByText('details.externalIdentifier')).toBeNull();
  view.unmount();
  state.user = { ...state.user, externalIdentifier: 'EXT-1' };
  show();
  expect(screen.getByText('details.externalIdentifier')).toBeInTheDocument();
});

it('names the state of the account: active, locked, or disabled, which wins', () => {
  state.manageCards = true;
  const view = show();
  expect(screen.getByText('status.active')).toBeTruthy();
  view.unmount();
  state.lockedUntil = '2030-01-01T00:00:00Z';
  const locked = show();
  expect(screen.getByText('status.locked')).toBeTruthy();
  expect(screen.getByText('Account lock 7')).toBeTruthy();
  locked.unmount();
  state.user = { id: 7, username: 'Ada', authenticationDetails: [], isDisabled: true };
  show();
  expect(screen.getByText('disabledChip')).toBeTruthy();
  expect(screen.queryByText('status.locked')).toBeNull();
  expect(screen.getByText('disable.disabledDescription')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'disable.actions.enable' })).toBeTruthy();
});

it('links to the account page instead of offering the password and email editors on the own account', () => {
  state.manageCards = true;
  const view = show();
  click('user-topic-password-action');
  expect(screen.getByText('Password editor')).toBeTruthy();
  view.unmount();
  const profile = show();
  click('user-topic-profile-action');
  expect(screen.getByText('Email editor')).toBeTruthy();
  profile.unmount();

  state.me = 7;
  const ownPassword = show();
  click('user-topic-password-action');
  expect(screen.queryByText('Password editor')).toBeNull();
  expect(screen.getByRole('link').getAttribute('href')).toBe('/account?section=password');
  ownPassword.unmount();
  show();
  click('user-topic-profile-action');
  expect(screen.getByText('Name editor')).toBeTruthy();
  expect(screen.queryByText('Email editor')).toBeNull();
  expect(screen.getByRole('link').getAttribute('href')).toBe('/account?section=profile');
});

const linked = (overrides: object = {}) => {
  state.manageCards = true;
  state.user = {
    id: 7,
    username: 'Ada',
    authenticationDetails: [{ providerId: 3, providerType: SsoProviderType.OIDC, ssoSubject: 'subject' }],
  };
  state.ssoLink = {
    linked: true,
    providerDeleted: false,
    roles: [],
    deleteRolesRefusal: null,
    emailConfigured: true,
    ...overrides,
  };
  state.disconnect.mockResolvedValue({ emailSent: true, administratorKept: false, sessionsLeftOpen: false });
};

it.each([true, false])('marks the provider as deleted only when the server says so (%s)', (providerDeleted) => {
  // the provider list is empty either way, as it is without an SSO license
  linked({ providerDeleted });
  show();
  click('user-topic-sso-details');
  expect(screen.queryByText('sso.providerDeleted') !== null).toBe(providerDeleted);
});

it.each([true, false])('treats a linked user as an ordinary one without the SSO module (wide: %s)', (wide) => {
  linked();
  state.wide = wide;
  state.license = { valid: true, modules: ['attractap'] };
  show();

  expect(byCy('user-topic-sso')).toBeNull();
  expect(screen.queryByText('password.sso')).toBeNull();
  click(wide ? 'user-topic-password-action' : 'user-topic-password');
  expect(screen.getByText('Password editor')).toBeTruthy();
});

it('disconnects after a confirmation when there are no roles to decide about', async () => {
  linked();
  show();
  fireEvent.click(byCy('user-sso-disconnect-button'));
  expect(state.disconnect).not.toHaveBeenCalled();
  await screen.findByRole('alertdialog');
  click('user-sso-disconnect-confirm-button');
  await waitFor(() => expect(state.success).toHaveBeenCalled());
  expect(state.disconnect).toHaveBeenCalledWith({ path: { id: 7 }, query: { roleHandling: undefined } });
});

it('does not promise an email to a disabled account', async () => {
  linked();
  state.user = { ...state.user, isDisabled: true };
  state.disconnect.mockResolvedValue({ emailSent: false, administratorKept: false });
  show();
  fireEvent.click(byCy('user-sso-disconnect-button'));
  expect(await screen.findByText(/sso.disconnect.disabled/)).toBeTruthy();
  expect(screen.queryByText(/sso.disconnect.email/)).toBeNull();
  expect(screen.queryByText(/sso.disconnect.sessions/)).toBeNull();
  click('user-sso-disconnect-confirm-button');
  await waitFor(() =>
    expect(state.success).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'sso.disconnect.success.disabled' }),
    ),
  );
});

it.each([[[]], [[{ key: 'member', name: 'Member' }]]])(
  'sends one request for a double press (roles: %s)',
  async (roles) => {
    linked({ roles });
    state.disconnect.mockReturnValue(new Promise(() => undefined));
    show();
    fireEvent.click(byCy('user-sso-disconnect-button'));
    await waitFor(() => expect(byCy('user-sso-disconnect-confirm-button')).toBeTruthy());
    const confirm = byCy('user-sso-disconnect-confirm-button');
    if (roles.length) fireEvent.click(screen.getByRole('radio', { name: /roles.convert.label/ }));
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await waitFor(() => expect(state.disconnect).toHaveBeenCalled());
    expect(state.disconnect).toHaveBeenCalledTimes(1);
  },
);

it('asks what happens to the roles from the provider, preselecting nothing', async () => {
  linked({ roles: [{ key: 'member', name: 'Member' }], deleteRolesRefusal: 'ROLES_EXCEED_OWN_PERMISSIONS' });
  show();
  fireEvent.click(byCy('user-sso-disconnect-button'));
  await waitFor(() => expect(byCy('user-sso-disconnect-confirm-button')).toBeTruthy());
  const confirm = byCy('user-sso-disconnect-confirm-button');
  expect(confirm).toBeDisabled();
  expect(screen.getByRole('radio', { name: /roles.delete.label/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('radio', { name: /roles.convert.label/ }));
  fireEvent.click(confirm);
  await waitFor(() => expect(state.success).toHaveBeenCalled());
  expect(state.disconnect).toHaveBeenCalledWith({ path: { id: 7 }, query: { roleHandling: 'convert' } });
});

it('does not offer disconnecting the own account while email is not set up', () => {
  linked({ emailConfigured: false });
  state.me = 7;
  show();
  expect(byCy('user-sso-disconnect-button')).toBeDisabled();
  expect(screen.getByText('sso.disconnect.selfNoEmail')).toBeTruthy();
});

it('says so and offers a retry when the SSO link cannot be checked', () => {
  linked();
  state.ssoLink = undefined;
  state.ssoLinkFailed = true;
  show();
  // in the side panel, without opening anything
  click('user-topic-sso-retry');
  expect(state.refetchSsoLink).toHaveBeenCalledTimes(1);
  click('user-topic-sso-details');
  expect(byCy('user-sso-link-failed')).toHaveTextContent('sso.linkFailed');
  expect(byCy('user-sso-disconnect-button')).toBeNull();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'sso.retry' }));
  expect(state.refetchSsoLink).toHaveBeenCalledTimes(2);
});

it('offers disconnecting only to those who may update users', () => {
  linked();
  state.manageCards = false;
  show();
  expect(byCy('user-sso-disconnect-button')).toBeNull();
});

const openDisconnect = async () => {
  show();
  fireEvent.click(byCy('user-sso-disconnect-button'));
  await waitFor(() => expect(byCy('user-sso-disconnect-confirm-button')).toBeTruthy());
  return byCy('user-sso-disconnect-confirm-button');
};

it.each([
  ['administratorKept', { administratorKept: true }, 'success', /emailSent sso.disconnect.success.administratorKept$/],
  ['noEmail', { emailSent: false }, 'success', /success.noEmail$/],
  ['sessionsLeftOpen', { sessionsLeftOpen: true }, 'warning', /emailSent sso.disconnect.success.sessionsLeftOpen$/],
] as const)('reports the result of removing the roles (%s)', async (_name, result, toast, description) => {
  linked({ roles: [{ key: 'member', name: 'Member' }] });
  state.disconnect.mockResolvedValue({
    emailSent: true,
    administratorKept: false,
    sessionsLeftOpen: false,
    ...result,
  });
  const confirm = await openDisconnect();
  fireEvent.click(screen.getByRole('radio', { name: /roles.delete.label/ }));
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(state[toast]).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringMatching(description) }),
    ),
  );
  expect(state.disconnect).toHaveBeenCalledWith({ path: { id: 7 }, query: { roleHandling: 'delete' } });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it.each([[[]], [[{ key: 'member', name: 'Member' }]]])(
  'keeps the dialog open after a failure (roles: %s)',
  async (roles) => {
    linked({ roles });
    state.disconnect.mockRejectedValue(new Error('offline'));
    const confirm = await openDisconnect();
    if (roles.length) fireEvent.click(screen.getByRole('radio', { name: /roles.convert.label/ }));
    fireEvent.click(confirm);
    await waitFor(() => expect(state.error).toHaveBeenCalled());
    await act(async () => undefined);
    expect(byCy('user-sso-disconnect-confirm-button')).toBeEnabled();
    expect(state.success).not.toHaveBeenCalled();
  },
);

it('announces why removing the roles is no longer possible', async () => {
  linked({ roles: [{ key: 'member', name: 'Member' }] });
  const view = show();
  fireEvent.click(byCy('user-sso-disconnect-button'));
  fireEvent.click(await screen.findByRole('radio', { name: /roles.delete.label/ }));
  state.ssoLink = { ...state.ssoLink, deleteRolesRefusal: 'MISSING_ROLE_MANAGEMENT' };
  view.rerender(tree());
  expect(screen.getByRole('alert')).toHaveTextContent('sso.disconnect.refusal.MISSING_ROLE_MANAGEMENT');
  expect(byCy('user-sso-disconnect-confirm-button')).toBeDisabled();
});

it('does not promise a disabled account that it can sign in', async () => {
  linked({ providerDeleted: true });
  state.user = { ...state.user, isDisabled: true };
  await openDisconnect();
  expect(screen.getByText('sso.disconnect.descriptionDisabled sso.disconnect.disabled')).toBeTruthy();
});

it('does not say that SSO stops working when the provider is already gone', async () => {
  linked({ providerDeleted: true });
  await openDisconnect();
  expect(screen.getByText(/sso.disconnect.descriptionProviderDeleted sso.disconnect.email/)).toBeTruthy();
});

it('shows that the SSO link is loading', () => {
  linked();
  state.ssoLink = undefined;
  state.ssoLinkFetching = true;
  show();
  click('user-topic-sso-details');
  expect(screen.getByText('sso.loading').closest('[role=status]')).toBeTruthy();
  expect(screen.queryByText('sso.linkFailed')).toBeNull();
});
it('opens the statistics of the person only with the permission to see those of others', () => {
  const view = show();
  expect(screen.queryByRole('button', { name: 'statistics' })).toBeNull();
  view.unmount();
  state.canReport = true;
  show();
  fireEvent.click(screen.getByRole('button', { name: 'statistics' }));
  expect(screen.getByRole('status').textContent).toBe('/statistics?users=7');
});

it('offers no recovery task for a user without two-factor sign-in', () => {
  state.manageCards = true;
  state.recovery = { totpEnabled: false, pendingRequest: null };
  show();
  expect(byCy('user-topic-two-factor')).toHaveTextContent('twoFactor.notSetUp');
  expect(byCy('user-topic-two-factor-action')).toBeNull();
});

it.each([
  ['users.update', 'account.disable', 'admin-disable-user-button', 'admin-delete-user-open-modal'],
  ['users.delete', 'account.delete', 'admin-delete-user-open-modal', 'admin-disable-user-button'],
])('offers only what %s allows for the account', (permission, label, offered, hidden) => {
  state.granted = [permission];
  show();
  expect(byCy('user-topic-account')).toHaveTextContent(label);
  click('user-topic-account');
  expect(byCy(offered)).toBeTruthy();
  expect(byCy(hidden)).toBeNull();
});

it('leaves out the roles tile without the permission, and opens no editor from the link', () => {
  state.granted = ['users.read'];
  const view = show('/users/7?assignRoleId=3');
  expect(screen.queryByText('Role editor')).toBeNull();
  expect(byCy('user-topic-roles')).toHaveTextContent('roles.notAllowed');
  view.unmount();
  state.wide = false;
  show();
  expect(byCy('user-topic-roles')).toBeNull();
  // Read-only tiles are text, not buttons.
  expect(byCy('user-topic-password').tagName).toBe('DIV');
});

it('says whether a password is set', () => {
  state.user = { id: 7, username: 'Ada', authenticationDetails: [{ type: AuthenticationType.LOCAL_PASSWORD }] };
  show();
  expect(byCy('user-topic-password')).toHaveTextContent('password.set');
});

it.each([true, false])('can ask again for a two-factor state that did not load (wide: %s)', (wide) => {
  state.wide = wide;
  state.manageCards = true;
  state.recoveryFailed = true;
  const view = show();
  const retry = wide ? 'user-topic-two-factor-action' : 'user-topic-two-factor';
  click(retry);
  expect(state.refetchRecovery).toHaveBeenCalledTimes(1);
  // A query without data has no error while it tries again. The button, and with it the focus, stays.
  state.recoveryFailed = false;
  view.rerender(tree());
  expect(byCy(retry).tagName).toBe('BUTTON');
  expect(screen.queryByText('Two-factor recovery 7')).toBeNull();
});

it('closes the SSO details when the user is disconnected', async () => {
  linked();
  const view = show();
  click('user-topic-sso-details');
  expect(screen.getByRole('dialog')).toBeTruthy();
  state.user = { id: 7, username: 'Ada', authenticationDetails: [] };
  state.ssoLink = { linked: false };
  view.rerender(tree());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(byCy('user-topic-sso')).toHaveTextContent('sso.notLinkedChip');
  // Linked again, they stay closed until asked for.
  linked();
  view.rerender(tree());
  expect(byCy('user-topic-sso-details')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});
