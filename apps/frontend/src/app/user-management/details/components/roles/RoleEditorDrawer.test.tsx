import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { RoleEditorDrawer } from './RoleEditorDrawer';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import type { SsoProvider, User } from '@attraccess/react-query-client';

const assignRoleMock = vi.fn().mockResolvedValue(undefined);
const revokeRoleMock = vi.fn().mockResolvedValue(undefined);
const closeMock = vi.fn();
// Toasts live in a global queue that outlives each test, so assert on the hook instead of the toast text.
const toastSuccessMock = vi.fn();
const toastApiErrorMock = vi.fn();

const ROLES = [
  { id: 1, key: 'resource-manager', name: 'Resource Manager', rolePermissions: [], isSystemManaged: true },
  { id: 2, key: 'system-admin', name: 'System Admin', rolePermissions: [], isSystemManaged: true },
  { id: 3, key: 'user-manager', name: 'User Manager', rolePermissions: [], isSystemManaged: true },
  { id: 4, key: 'billing-manager', name: 'Billing Manager', rolePermissions: [], isSystemManaged: true },
  { id: 5, key: 'administrator', name: 'Administrator', rolePermissions: [], isSystemManaged: true },
  { id: 6, key: 'user', name: 'User', rolePermissions: [], isSystemManaged: true },
  { id: 7, key: 'my-custom-role', name: 'My Custom Role', rolePermissions: [], isSystemManaged: false },
];

// Stable reference — must not be inline in the mock factory; a new array on every hook
// call makes userRoles change reference each render and causes an infinite useEffect loop.
const USER_ROLE_ASSIGNMENTS_MANUAL = [
  { roleId: 1, source: 'manual', role: ROLES[0] },
  { roleId: 3, source: 'manual', role: ROLES[2] },
];

const USER_ROLE_ASSIGNMENTS_WITH_SSO = [
  { roleId: 1, source: 'manual', role: ROLES[0] },
  { roleId: 2, source: 'sso', ssoProviderId: 10, ssoProviderType: 'oidc', externalValue: 'admins', role: ROLES[1] },
  // administrator via SSO — not in manageable list
  {
    roleId: 5,
    source: 'sso',
    ssoProviderId: 10,
    ssoProviderType: 'oidc',
    externalValue: 'administrators',
    role: ROLES[4],
  },
];

const sso = { source: 'sso', ssoProviderId: 10, ssoProviderType: 'oidc', externalValue: 'g' };
const USER_ROLE_ASSIGNMENTS_MANUAL_ADMIN = [
  { roleId: 5, source: 'manual', role: ROLES[4] },
  { roleId: 1, source: 'manual', role: ROLES[0] },
];
const USER_ROLE_ASSIGNMENTS_WITH_USER = [{ roleId: 6, source: 'manual', role: ROLES[5] }];
const USER_ROLE_ASSIGNMENTS_BOTH = [
  { roleId: 1, source: 'manual', role: ROLES[0] },
  { roleId: 1, ...sso, role: ROLES[0] },
];
const USER_ROLE_ASSIGNMENTS_ALL_SSO = ROLES.map((r) => ({
  roleId: r.id,
  ...sso,
  role: r,
}));
const USER_ROLE_ASSIGNMENTS_SAVE_MIX = [
  { roleId: 1, source: 'manual', role: ROLES[0] },
  { roleId: 2, ...sso, role: ROLES[1] },
  { roleId: 5, source: 'manual', role: ROLES[4] },
];

let currentUserRoles: Array<Record<string, unknown>> = USER_ROLE_ASSIGNMENTS_MANUAL;

const access = vi.hoisted(() => ({
  me: 99,
  /** Permissions the viewer does not have. */
  missing: [] as string[],
  permissions: [] as Record<string, unknown>[],
  /** Permissions whose license module is missing. */
  ofMissingModules: [] as string[],
  /** How often the roles or the assignments were asked for. */
  requests: 0,
  rolesFailures: 0,
  assignmentFailures: 0,
  permissionFailures: 0,
  /** Holds back the next read of the assignments. */
  hold: undefined as Promise<void> | undefined,
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: access.me }, hasPermissionKey: (key: string) => !access.missing.includes(key) }),
}));

vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('../../../../../components/permissionPicker/useShownPermissions', () => ({
  useShownPermissions: () => (key: string) => !access.ofMissingModules.includes(key),
}));

// Translations are NOT mocked: the component's labels come from the real RBAC catalog
// via useRbacCatalogTranslations, so the fixture names above (e.g. 'System Admin') must
// not appear in the output — the catalog name ('System Administrator') must.

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    LabeledSwitch: ({
      children,
      isSelected,
      isDisabled,
      onChange,
      'aria-describedby': ariaDescribedBy,
      ...props
    }: Record<string, unknown>) => (
      <label {...props}>
        {/* like the real Switch, aria-describedby lands on the focusable input */}
        <input
          aria-describedby={ariaDescribedBy as string | undefined}
          type="checkbox"
          checked={Boolean(isSelected)}
          disabled={Boolean(isDisabled)}
          onChange={(e) => (onChange as (value: boolean) => void)?.(e.target.checked)}
        />
        {children as React.ReactNode}
      </label>
    ),
  }))()),
}));

vi.mock('../../../../../components/toastProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../components/toastProvider')>()),
  useToastMessage: () => ({ success: toastSuccessMock, apiError: toastApiErrorMock }),
}));

// The role assignments go through a real useQuery on the test QueryClient, so invalidation, the cache and
// react-query's structural sharing (an unchanged refetch keeps the same reference) behave as in the app.
vi.mock('@attraccess/react-query-client', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  const keyFn = (options: unknown) => ['useGetUserRoleAssignmentsKey', options];
  return {
    useListRoles: (_options: unknown, _key: unknown, query: { enabled: boolean }) =>
      useQuery({
        queryKey: ['roles'],
        queryFn: async () => {
          access.requests += 1;
          if (access.rolesFailures-- > 0) throw new Error('Unavailable');
          return ROLES;
        },
        ...query,
      }),
    useGetUserRoleAssignments: (options: unknown, _key: unknown, query: { enabled: boolean }) =>
      useQuery({
        queryKey: keyFn(options),
        queryFn: async () => {
          access.requests += 1;
          await access.hold;
          if (access.assignmentFailures-- > 0) throw new Error('Unavailable');
          return currentUserRoles;
        },
        ...query,
      }),
    useListPermissions: () =>
      useQuery({
        queryKey: ['permissions'],
        queryFn: async () => {
          if (access.permissionFailures-- > 0) throw new Error('Unavailable');
          return access.permissions;
        },
      }),
    useAssignRoleToUser: () => ({ mutateAsync: assignRoleMock, isPending: false }),
    useRevokeRoleFromUser: () => ({ mutateAsync: revokeRoleMock, isPending: false }),
    useGetUserRoleAssignmentsKey: 'useGetUserRoleAssignmentsKey',
    UseGetUserRoleAssignmentsKeyFn: keyFn,
    UseUserResourceAccessGetKeyFn: (options: unknown) => ['useUserResourceAccessGet', options],
    ApiError: class ApiError extends Error {},
  };
});

describe('RoleEditorDrawer', () => {
  beforeEach(() => {
    assignRoleMock.mockClear();
    revokeRoleMock.mockClear();
    toastSuccessMock.mockClear();
    toastApiErrorMock.mockClear();
    closeMock.mockClear();
    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL;
    Object.assign(access, {
      me: 99,
      missing: [],
      permissions: [],
      ofMissingModules: [],
      requests: 0,
      rolesFailures: 0,
      assignmentFailures: 0,
      permissionFailures: 0,
      hold: undefined,
    });
  });

  it('locks every role on the own account, says who can change them and offers no Save', async () => {
    access.me = 7;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} preselectedRoleId={4} />, {
      wrapper: TestWrapper,
    });

    expect(await screen.findByText('Another administrator has to change your roles.')).toBeInTheDocument();
    for (const toggle of screen.getAllByRole('checkbox')) expect(toggle).toBeDisabled();
    expect(screen.getByLabelText('Billing Manager')).not.toBeChecked();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('locks a role with permissions the viewer does not have, whatever the link preselects', async () => {
    access.missing = ['billing.manage'];
    const billing = ROLES[3] as { rolePermissions: unknown[] };
    billing.rolePermissions = [{ permissionKey: 'billing.manage' }];
    try {
      render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} preselectedRoleId={4} />, {
        wrapper: TestWrapper,
      });
      const toggle = await screen.findByLabelText('Billing Manager');
      expect(toggle).toBeDisabled();
      expect(toggle).not.toBeChecked();
      expect(toggle).toHaveAccessibleDescription('Contains permissions you do not have, so you cannot give it.');
    } finally {
      billing.rolePermissions = [];
    }
  });

  it('shows what the switched-on roles allow, by category, before saving', async () => {
    const [resourceManager, billing] = [ROLES[0], ROLES[3]] as { rolePermissions: unknown[] }[];
    resourceManager.rolePermissions = [{ permissionKey: 'matter.devices.read' }];
    billing.rolePermissions = [{ permissionKey: 'plugin.other' }];
    access.permissions = [
      {
        key: 'matter.devices.read',
        label: 'View Matter devices',
        description: '',
        category: 'plugin:matter',
        pluginName: 'matter',
        categoryLabel: 'Matter & Thread',
      },
      { key: 'plugin.other', label: 'Do something', description: '' },
    ];
    try {
      const view = render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
      await userEvent.click(await screen.findByRole('button', { name: /Matter & Thread/ }));
      expect(screen.getByRole('button', { name: /Matter & Thread/ })).toHaveTextContent('1 of 1');
      expect(screen.queryByText('plugin:matter')).not.toBeInTheDocument();
      const other = screen.getByRole('button', { name: /Other/ });
      expect(other).toHaveTextContent('0 of 1');
      await userEvent.click(screen.getByLabelText('Billing Manager'));
      expect(other).toHaveTextContent('1 of 1');
      expect(assignRoleMock).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      resourceManager.rolePermissions = [];
      billing.rolePermissions = [];
    }
  });

  it('neither lists nor counts permissions of missing modules', async () => {
    access.permissions = [
      { key: 'users.read', label: 'View users', description: '', category: 'users' },
      { key: 'users.rfid-cards.manage', label: 'Manage cards', description: '', category: 'users' },
      { key: 'billing.read', label: 'View billing', description: '', category: 'billing' },
    ];
    access.ofMissingModules = ['users.rfid-cards.manage', 'billing.read'];
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });

    expect(await screen.findByRole('button', { name: /0 of 1/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /\d of \d/ })).toHaveLength(1);
  });

  it('keeps a held role the viewer could not give, and never takes it away on save', async () => {
    access.missing = ['resources.update'];
    const held = ROLES[0] as { rolePermissions: unknown[] };
    held.rolePermissions = [{ permissionKey: 'resources.update' }];
    try {
      render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
      const toggle = await screen.findByLabelText('Resource Manager');
      expect(toggle).toBeDisabled();
      expect(toggle).toBeChecked();
      expect(toggle).toHaveAccessibleDescription(/cannot take it away/);
      await userEvent.click(screen.getByLabelText('Billing Manager'));
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(assignRoleMock).toHaveBeenCalledTimes(1));
      expect(revokeRoleMock).not.toHaveBeenCalled();
    } finally {
      held.rolePermissions = [];
    }
  });

  it('names every role that gives a permission, and says when none does', async () => {
    const [resourceManager, , userManager] = ROLES as unknown as { rolePermissions: unknown[] }[];
    resourceManager.rolePermissions = [{ permissionKey: 'plugin.one' }];
    userManager.rolePermissions = [{ permissionKey: 'plugin.one' }];
    access.permissions = [
      { key: 'plugin.one', label: 'Do one thing', description: '' },
      { key: 'plugin.two', label: 'Do another', description: '' },
    ];
    try {
      render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
      await userEvent.click(await screen.findByRole('button', { name: /Other/ }));
      const rows = [...document.querySelectorAll('[data-cy="user-role-permission"]')];
      expect(rows).toHaveLength(2);
      expect(rows[0]).toHaveTextContent(/Do one thing.*Resource Manager, User Manager/);
      expect(rows[1]).toHaveTextContent(/Do another.*Not granted/);
    } finally {
      resourceManager.rolePermissions = [];
      userManager.rolePermissions = [];
    }
  });

  it('offers a retry when only the permissions cannot be loaded', async () => {
    access.permissionFailures = 1;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText('Resource Manager')).toBeChecked();
  });

  it('stays busy until the roles are read again, then closes and refreshes what the user may use', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    let release: () => void = () => undefined;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    await userEvent.click(await screen.findByLabelText('Resource Manager'));
    access.hold = new Promise((resolve) => (release = resolve));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(revokeRoleMock).toHaveBeenCalledTimes(1));

    // The switches still come from the old assignments here: a second save would revoke the role again.
    await userEvent.click(screen.getByRole('button', { name: /Save/ }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByLabelText('Billing Manager')).toBeDisabled();
    expect(closeMock).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(closeMock).toHaveBeenCalledTimes(1));
    expect(revokeRoleMock).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['useUserResourceAccessGet', { path: { userId: 7 } }],
    });
    invalidate.mockRestore();
  });

  it.each(['rolesFailures', 'assignmentFailures'] as const)(
    'offers a retry instead of the form when a load fails (%s), then shows the form',
    async (failing) => {
      access[failing] = 2;
      render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });

      expect(await screen.findByText('Could not load the roles')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
      // A retry that fails again keeps the message.
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(access[failing]).toBe(0));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).not.toHaveAttribute('data-pending'));
      expect(screen.getByText('Could not load the roles')).toBeInTheDocument();
      // Only what failed was asked for again.
      expect(access.requests).toBe(3);

      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeChecked());
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    },
  );

  it('keeps the form usable when the roles cannot be loaded again', async () => {
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    await userEvent.click(await screen.findByLabelText('Billing Manager'));
    // Saving asks for the assignments again, and again and again in vain.
    access.assignmentFailures = Infinity;
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalled());
    expect(screen.queryByText('Could not load the roles')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Resource Manager')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows no banner and editable switches for an SSO-linked user without SSO assignments', async () => {
    // The provider maps resource-manager, but the user holds it manually only: the mapping alone locks nothing.
    const providersById = new Map([
      [10, { id: 10, name: 'Corp', oidcConfiguration: { roleMappings: { 'resource-manager': ['staff'] } } }],
    ]) as unknown as Map<number, SsoProvider>;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 1 } as User} providersById={providersById} />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeEnabled());
    expect(screen.queryByText('Managed by SSO')).not.toBeInTheDocument();
    expect(screen.getByLabelText('System Administrator')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows current role assignments as checked', async () => {
    const user = { id: 7 } as User;
    render(<RoleEditorDrawer onClose={closeMock} user={user} />, { wrapper: TestWrapper });

    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeChecked());
    expect(screen.getByLabelText('User Manager')).toBeChecked();
    // Catalog name, not the fixture's 'System Admin'
    expect(screen.getByLabelText('System Administrator')).not.toBeChecked();
    expect(screen.queryByLabelText('System Admin')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Billing Manager')).not.toBeChecked();
  });

  it('calls assignRole and revokeRole on save', async () => {
    const user = { id: 7 } as User;
    render(<RoleEditorDrawer onClose={closeMock} user={user} />, { wrapper: TestWrapper });

    // Toggle: uncheck resource-manager (id=1), check billing-manager (id=4)
    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeInTheDocument());
    await userEvent.click(screen.getByLabelText('Resource Manager'));
    await userEvent.click(screen.getByLabelText('Billing Manager'));

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(assignRoleMock).toHaveBeenCalledWith({ path: { id: user.id }, body: { roleId: 4 } });
      expect(revokeRoleMock).toHaveBeenCalledWith({ path: { id: user.id, roleId: 1 } });
    });
  });

  it('shows SSO badge, banner and a locked row for SSO-granted roles', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_WITH_SSO;
    const providersById = new Map([[10, { id: 10, name: 'MyOIDC' }]]) as unknown as Map<number, SsoProvider>;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} providersById={providersById} />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => expect(screen.getByText(/Via SSO: MyOIDC · admins/)).toBeInTheDocument());
    expect(screen.getByText('Managed by SSO')).toBeInTheDocument();
    // two SSO assignments from one provider name it once
    expect(screen.getByText('Some roles are managed by MyOIDC and cannot be edited here.')).toBeInTheDocument();
    expect(screen.getByLabelText('System Administrator')).toBeDisabled();
    expect(screen.getByLabelText('System Administrator')).toBeChecked();
    // Resource Manager is held manually: editable, and Save stays enabled
    expect(screen.getByLabelText('Resource Manager')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('falls back to type #id in the banner when the provider is unknown', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_WITH_SSO;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} />, { wrapper: TestWrapper });
    expect(
      await screen.findByText('Some roles are managed by oidc #10 and cannot be edited here.'),
    ).toBeInTheDocument();
  });

  it('falls back to a generic provider name when no SSO assignment can be named', async () => {
    // SSO-held Administrator alone also shows the banner
    currentUserRoles = [{ roleId: 5, source: 'sso', ssoProviderId: null, ssoProviderType: null, role: ROLES[4] }];
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} />, { wrapper: TestWrapper });
    expect(
      await screen.findByText('Some roles are managed by the SSO provider and cannot be edited here.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Administrator')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('names every provider once and drops the generic fallback when one can be named', async () => {
    currentUserRoles = [
      { roleId: 1, ...sso, ssoProviderId: 10, role: ROLES[0] },
      { roleId: 2, ...sso, ssoProviderId: 11, ssoProviderType: 'saml', role: ROLES[1] },
      { roleId: 3, ...sso, ssoProviderId: null, ssoProviderType: null, role: ROLES[2] },
    ];
    const providersById = new Map([[10, { id: 10, name: 'Corp' }]]) as unknown as Map<number, SsoProvider>;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} providersById={providersById} />, {
      wrapper: TestWrapper,
    });
    expect(
      await screen.findByText('Some roles are managed by Corp, saml #11 and cannot be edited here.'),
    ).toBeInTheDocument();
  });

  it('shows a locked Administrator row with its SSO badge when held via SSO', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_WITH_SSO;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} />, { wrapper: TestWrapper });

    const admin = await screen.findByLabelText('Administrator');
    expect(admin).toBeDisabled();
    expect(admin).toBeChecked();
    expect(screen.getByText(/Via SSO: #10 · administrators/)).toBeInTheDocument();
    expect(screen.queryByText('SSO-managed roles')).not.toBeInTheDocument();
  });

  it('shows a manually held Administrator as a locked row with a reason and no banner', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL_ADMIN;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });

    const admin = await screen.findByLabelText('Administrator');
    expect(admin).toBeDisabled();
    expect(admin).toBeChecked();
    expect(screen.getByText('The Administrator role cannot be changed here.')).toBeInTheDocument();
    // the reason describes the switch for screen readers
    expect(admin).toHaveAccessibleDescription('The Administrator role cannot be changed here.');
    expect(screen.queryByText('Managed by SSO')).not.toBeInTheDocument();
    // locked rows come first
    const labels = screen.getAllByRole('checkbox').map((el) => el.parentElement?.textContent);
    expect(labels[0]).toBe('Administrator');
  });

  it('shows a locked User row when held and hides Administrator and User when not held', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_WITH_USER;
    const view = render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    const userSwitch = await screen.findByLabelText('User');
    expect(userSwitch).toBeDisabled();
    expect(userSwitch).toBeChecked();
    expect(screen.getByText(/New accounts get this role automatically/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Administrator')).not.toBeInTheDocument();
    view.unmount();

    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    await screen.findByLabelText('Resource Manager');
    expect(screen.queryByLabelText('User')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Administrator')).not.toBeInTheDocument();
  });

  it('renders a System or Custom badge on every row, locked rows included', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL_ADMIN;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, {
      wrapper: TestWrapper,
    });
    await screen.findByLabelText('Resource Manager');
    // Administrator (locked) + roles 1-4 are system roles; My Custom Role is custom
    expect(screen.getAllByText('System')).toHaveLength(5);
    expect(screen.getAllByText('Custom')).toHaveLength(1);
    expect(document.querySelector('[data-cy="user-permission-form-administrator-source"]')).toHaveTextContent('System');
    expect(document.querySelector('[data-cy="user-permission-form-my-custom-role-source"]')).toHaveTextContent(
      'Custom',
    );
    // chip stays out of the switch's accessible name
    expect(screen.getByLabelText('My Custom Role')).toBeInTheDocument();
  });

  it('locks a role held both manually and via SSO', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_BOTH;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} />, { wrapper: TestWrapper });
    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeDisabled());
    expect(screen.getByLabelText('Resource Manager')).toBeChecked();
    // one row, one SSO badge (the manual assignment adds none), and the banner
    expect(screen.getAllByLabelText('Resource Manager')).toHaveLength(1);
    expect(screen.getAllByText(/Via SSO/)).toHaveLength(1);
    expect(screen.getByText('Managed by SSO')).toBeInTheDocument();
  });

  it('disables Save when every row is locked', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_ALL_SSO;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} />, { wrapper: TestWrapper });
    await screen.findByLabelText('Administrator');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('never assigns or revokes locked rows or SSO-held roles on save', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_SAVE_MIX;
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 5 } as User} preselectedRoleId={5} />, {
      wrapper: TestWrapper,
    });

    await userEvent.click(await screen.findByLabelText('Billing Manager'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(assignRoleMock).toHaveBeenCalledTimes(1));
    expect(assignRoleMock).toHaveBeenCalledWith({ path: { id: 5 }, body: { roleId: 4 } });
    expect(revokeRoleMock).not.toHaveBeenCalled();
  });

  it.each([
    [5, 'Administrator'],
    [6, 'User'],
  ])('ignores assignRoleId=%i (%s) when the user does not hold it', async (roleId, label) => {
    // Both the preselect guard and the editable-rows filter in save keep this role out.
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} preselectedRoleId={roleId} />, {
      wrapper: TestWrapper,
    });

    await userEvent.click(await screen.findByLabelText('Billing Manager'));
    expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(assignRoleMock).toHaveBeenCalledTimes(1));
    expect(assignRoleMock).toHaveBeenCalledWith({ path: { id: 7 }, body: { roleId: 4 } });
    expect(revokeRoleMock).not.toHaveBeenCalled();
  });

  it('preselects assignRoleId until the first save', async () => {
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} preselectedRoleId={4} />, {
      wrapper: TestWrapper,
    });

    const billing = await screen.findByLabelText('Billing Manager');
    await waitFor(() => expect(billing).toBeChecked());
    // The admin changes their mind: no Billing Manager, and Resource Manager off.
    await userEvent.click(billing);
    await userEvent.click(screen.getByLabelText('Resource Manager'));
    revokeRoleMock.mockImplementationOnce(async () => {
      currentUserRoles = [USER_ROLE_ASSIGNMENTS_MANUAL[1]];
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(revokeRoleMock).toHaveBeenCalledWith({ path: { id: 7, roleId: 1 } }));
    expect(assignRoleMock).not.toHaveBeenCalled();
    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledTimes(1));
    // The refetched roles reset the switches; the preselect does not come back.
    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).not.toBeChecked());
    expect(screen.getByLabelText('Billing Manager')).not.toBeChecked();
  });

  it('shows the server state after a partly failed save', async () => {
    assignRoleMock.mockRejectedValueOnce(new Error('You cannot grant a role whose permissions exceed your own'));
    revokeRoleMock.mockImplementationOnce(async () => {
      currentUserRoles = [USER_ROLE_ASSIGNMENTS_MANUAL[1]];
    });
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });

    await userEvent.click(await screen.findByLabelText('Billing Manager'));
    await userEvent.click(screen.getByLabelText('Resource Manager'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByLabelText('Billing Manager')).not.toBeChecked());
    expect(screen.getByLabelText('Resource Manager')).not.toBeChecked();
    expect(screen.getByLabelText('User Manager')).toBeChecked();
    expect(toastApiErrorMock).toHaveBeenCalledTimes(1);
    expect(toastSuccessMock).not.toHaveBeenCalled();
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('resets the switches to the server state when every change fails', async () => {
    assignRoleMock.mockRejectedValueOnce(new Error('You cannot grant a role whose permissions exceed your own'));
    render(<RoleEditorDrawer onClose={closeMock} user={{ id: 7 } as User} />, { wrapper: TestWrapper });

    const billing = await screen.findByLabelText('Billing Manager');
    await userEvent.click(billing);
    expect(billing).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(assignRoleMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('Billing Manager')).not.toBeChecked());
  });
});
