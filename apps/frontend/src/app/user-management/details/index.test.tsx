import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ApiError, SsoProviderType } from '@attraccess/react-query-client';
import { UserManagementDetailsPage } from './index';
const state = vi.hoisted(() => ({
  license: { valid: true, modules: ['sso', 'attractap'] } as { valid: boolean; modules: string[] } | undefined,
  user: undefined as Record<string, unknown> | undefined,
  me: 1,
  manageCards: false,
  canReport: false,
  roles: [] as { id: number; rolePermissions?: { permissionKey: string }[] }[],
  permissions: [] as {
    key: string;
    label: string;
    description: string;
    category?: string;
    pluginName?: string;
    categoryLabel?: string;
  }[],
  assignments: [] as { roleId: number }[],
  providers: [] as Record<string, unknown>[],
  ssoLink: undefined as Record<string, unknown> | undefined,
  ssoLinkFailed: false,
  ssoLinkFetching: false,
  refetchSsoLink: vi.fn(),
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
  permissionProps: {} as {
    roleIdToAssign?: number;
  },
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
  useListRoles: () => ({ data: state.loading ? undefined : state.roles, isLoading: state.loading }),
  useListPermissions: () => ({ data: state.permissions }),
  useGetUserRoleAssignments: () => ({ data: state.assignments }),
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
        : permission === 'users.roles.manage' || state.manageCards,
  }),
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
vi.mock('./components/permissionsForm', () => ({
  UserPermissionForm: (props: typeof state.permissionProps) => {
    state.permissionProps = props;
    return <div>Permission editor</div>;
  },
}));
vi.mock('./components/AccountLockoutNotice', () => ({
  AccountLockoutNotice: ({ userId }: { userId: number }) => <div>Account lock {userId}</div>,
}));
vi.mock('./components/setPasswordForm', () => ({ SetPasswordForm: () => <div>Password editor</div> }));
vi.mock('./components/changeUsername', () => ({ ChangeUsernameForm: () => <div>Username editor</div> }));
vi.mock('./components/changeName', () => ({ ChangeNameForm: () => <div>Name editor</div> }));
vi.mock('./components/changeEmail', () => ({ ChangeEmailForm: () => <div>Email editor</div> }));
vi.mock('./components/introductions/UserIntroductionsSection', () => ({
  UserIntroductionsSection: ({ userId }: { userId: number }) => <div>Introductions {userId}</div>,
}));
vi.mock('./components/UserAccessSection', () => ({ UserAccessSection: () => <div>Access editor</div> }));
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
    roles: [],
    permissions: [],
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
it('rejects non-numeric routes and renders a pending user safely', () => {
  const view = show('/users/security');
  expect(screen.getByText('Not found')).toBeTruthy();
  view.unmount();
  state.user = undefined;
  state.userLoading = true;
  show();
  expect(screen.queryByText('Permission editor')).toBeNull();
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
  expect(screen.queryByText('Permission editor')).toBeNull();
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
it('combines assigned roles without exposing unassigned permissions, grouped by category', () => {
  state.roles = [
    { id: 1, rolePermissions: [{ permissionKey: 'read' }, { permissionKey: 'write' }] },
    { id: 2, rolePermissions: [{ permissionKey: 'read' }] },
    { id: 3, rolePermissions: [{ permissionKey: 'secret' }] },
  ];
  state.assignments = [{ roleId: 1 }, { roleId: 2 }];
  state.permissions = [
    { key: 'read', label: 'Read tools', description: 'Read description', category: 'Resources' },
    { key: 'write', label: 'Write tools', description: 'Write description' },
    { key: 'secret', label: 'Secret admin', description: 'Hidden' },
  ];
  show('/users/7?assignRoleId=3');
  expect(screen.getByText('effectivePermissions.caption')).toBeTruthy();
  expect(screen.getAllByText('Read tools')).toHaveLength(1);
  expect(screen.getByTitle('Write description')).toHaveTextContent('Write tools');
  expect(screen.getByText('effectivePermissions.uncategorized')).toBeTruthy();
  expect(screen.queryByText('Secret admin')).toBeNull();
  expect(state.permissionProps.roleIdToAssign).toBe(3);
});
it('lists plugin categories by their label after the core categories', () => {
  state.roles = [
    { id: 1, rolePermissions: [{ permissionKey: 'matter.devices.read' }, { permissionKey: 'resources.read' }] },
  ];
  state.assignments = [{ roleId: 1 }];
  state.permissions = [
    {
      key: 'matter.devices.read',
      label: 'View Matter devices',
      description: '',
      category: 'plugin:matter',
      pluginName: 'matter',
      categoryLabel: 'Matter & Thread',
    },
    { key: 'resources.read', label: 'Read resources', description: '', category: 'resources' },
  ];
  show();
  expect(screen.queryByText('plugin:matter')).toBeNull();
  const headings = screen.getAllByText(/^(resources|Matter & Thread)$/).map((node) => node.textContent);
  expect(headings).toEqual(['resources', 'Matter & Thread']);
});
it('shows loading and empty permissions and prevents self deletion', () => {
  state.loading = true;
  const view = show();
  expect(screen.getByText('effectivePermissions.loading')).toBeTruthy();
  expect(screen.getByText('effectivePermissions.caption')).toBeTruthy();
  view.unmount();
  state.loading = false;
  state.me = 7;
  show();
  expect(screen.getByText('effectivePermissions.empty')).toBeTruthy();
  expect(screen.getByText('effectivePermissions.caption')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'delete.actions.open' })).toBeDisabled();
  expect(screen.getByText('sso.notLinkedHint')).toBeTruthy();
});
it('lists linked OIDC and SAML identities without deriving role locks, tolerating missing providers and incomplete identities', () => {
  state.providers = [
    { id: 1, name: 'Corporate', oidcConfiguration: { roleMappings: { read: ['staff'], ignored: [] } } },
    { id: 2, samlConfiguration: { roleMappings: { write: ['editor'] } } },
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
      { type: 'password' },
    ],
  };
  show();
  expect(screen.getAllByText('Corporate')).toHaveLength(2);
  expect(screen.getByText('OIDC #99')).toBeTruthy();
  expect(screen.getByText('orphan')).toBeTruthy();
  expect(state.permissionProps).not.toHaveProperty('ssoManagedProviders');
  expect(state.permissionProps).not.toHaveProperty('ssoManagedPermissionKeys');
});
it('confirms deletion and returns to the list after success', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'delete.actions.open' }));
  fireEvent.click(await screen.findByRole('button', { name: 'delete.actions.confirm' }));
  expect(state.remove).toHaveBeenCalledWith({ path: { id: 7 } });
  act(() => state.options.onSuccess());
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'delete.success.title' }));
  expect(screen.getByText('User list')).toBeTruthy();
});
it('reports deletion failures and lets the administrator cancel', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'delete.actions.open' }));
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
])('hides the RFID management action for %s', (_name, license) => {
  state.manageCards = true;
  state.license = license;
  show();
  expect(screen.queryByRole('button', { name: 'rfidCards.manage' })).toBeNull();
});

it('shows the RFID management action only with the dedicated permission', () => {
  const view = show();
  expect(screen.queryByRole('button', { name: 'rfidCards.manage' })).toBeNull();
  view.unmount();
  state.manageCards = true;
  show();
  fireEvent.click(screen.getByRole('button', { name: 'rfidCards.manage' }));
  expect(screen.getByText('/users/7/rfid-cards')).toBeInTheDocument();
});

it('shows the external ID subtitle only when the user has one', () => {
  const view = show();
  expect(screen.queryByText('details.externalIdentifier')).toBeNull();
  view.unmount();
  state.user = { ...state.user, externalIdentifier: 'EXT-1' };
  show();
  expect(screen.getByText('details.externalIdentifier')).toBeInTheDocument();
});
it('shows a Disabled chip in the header of a disabled user only', () => {
  state.user = { id: 7, username: 'Ada', authenticationDetails: [], isDisabled: true };
  const view = show();
  expect(screen.getByText('disabledChip')).toBeTruthy();
  expect(screen.getByText('Access editor')).toBeTruthy();
  expect(screen.getByText('Two-factor recovery 7')).toBeTruthy();
  expect(screen.getByText('Account lock 7')).toBeTruthy();
  view.unmount();
  state.user = { id: 7, username: 'Ada', authenticationDetails: [], isDisabled: false };
  show();
  expect(screen.queryByText('disabledChip')).toBeNull();
});

it('links to the account page instead of offering the password and email editors on the own account', () => {
  const view = show();
  expect(screen.getByText('Password editor')).toBeTruthy();
  expect(screen.getByText('Email editor')).toBeTruthy();
  view.unmount();
  state.me = 7;
  show();
  expect(screen.queryByText('Password editor')).toBeNull();
  expect(screen.queryByText('Email editor')).toBeNull();
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
    expect.arrayContaining(['/account?section=profile', '/account?section=password']),
  );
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
  expect(screen.queryByText('sso.providerDeleted') !== null).toBe(providerDeleted);
});

it('disconnects after a confirmation when there are no roles to decide about', async () => {
  linked();
  show();
  fireEvent.click(screen.getByRole('button', { name: 'sso.disconnect.button' }));
  expect(state.disconnect).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'sso.disconnect.confirm' }));
  await waitFor(() => expect(state.success).toHaveBeenCalled());
  expect(state.disconnect).toHaveBeenCalledWith({ path: { id: 7 }, query: { roleHandling: undefined } });
});

it('does not promise an email to a disabled account', async () => {
  linked();
  state.user = { ...state.user, isDisabled: true };
  state.disconnect.mockResolvedValue({ emailSent: false, administratorKept: false });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'sso.disconnect.button' }));
  expect(await screen.findByText(/sso.disconnect.disabled/)).toBeTruthy();
  expect(screen.queryByText(/sso.disconnect.email/)).toBeNull();
  expect(screen.queryByText(/sso.disconnect.sessions/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'sso.disconnect.confirm' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'sso.disconnect.button' }));
    const confirm = await screen.findByRole('button', { name: 'sso.disconnect.confirm' });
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
  fireEvent.click(screen.getByRole('button', { name: 'sso.disconnect.button' }));
  const confirm = await screen.findByRole('button', { name: 'sso.disconnect.confirm' });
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
  expect(screen.getByRole('button', { name: 'sso.disconnect.button' })).toBeDisabled();
  expect(screen.getByText('sso.disconnect.selfNoEmail')).toBeTruthy();
});

it('says so and offers a retry when the SSO link cannot be checked', () => {
  linked();
  state.ssoLink = undefined;
  state.ssoLinkFailed = true;
  show();
  expect(screen.getByText('sso.linkFailed')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'sso.disconnect.button' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'sso.retry' }));
  expect(state.refetchSsoLink).toHaveBeenCalled();
});

it('offers disconnecting only to those who may update users', () => {
  linked();
  state.manageCards = false;
  show();
  expect(screen.queryByRole('button', { name: 'sso.disconnect.button' })).toBeNull();
});

const openDisconnect = async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'sso.disconnect.button' }));
  return screen.findByRole('button', { name: 'sso.disconnect.confirm' });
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
    expect(screen.getByRole('button', { name: 'sso.disconnect.confirm' })).toBeEnabled();
    expect(state.success).not.toHaveBeenCalled();
  },
);

it('announces why removing the roles is no longer possible', async () => {
  linked({ roles: [{ key: 'member', name: 'Member' }] });
  const view = show();
  fireEvent.click(screen.getByRole('button', { name: 'sso.disconnect.button' }));
  fireEvent.click(await screen.findByRole('radio', { name: /roles.delete.label/ }));
  state.ssoLink = { ...state.ssoLink, deleteRolesRefusal: 'MISSING_ROLE_MANAGEMENT' };
  view.rerender(tree());
  expect(screen.getByRole('alert')).toHaveTextContent('sso.disconnect.refusal.MISSING_ROLE_MANAGEMENT');
  expect(screen.getByRole('button', { name: 'sso.disconnect.confirm' })).toBeDisabled();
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
