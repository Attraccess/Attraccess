import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserPermissionForm } from './index';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import type { SsoProvider, User } from '@attraccess/react-query-client';

const assignRoleMock = vi.fn().mockResolvedValue(undefined);
const revokeRoleMock = vi.fn().mockResolvedValue(undefined);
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
  granted: true,
  /** How often the roles or the assignments were asked for. */
  requests: 0,
  rolesFailures: 0,
  assignmentFailures: 0,
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (key: string) => key === 'users.roles.manage' && access.granted }),
}));

vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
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
          if (access.assignmentFailures-- > 0) throw new Error('Unavailable');
          return currentUserRoles;
        },
        ...query,
      }),
    useAssignRoleToUser: () => ({ mutateAsync: assignRoleMock, isPending: false }),
    useRevokeRoleFromUser: () => ({ mutateAsync: revokeRoleMock, isPending: false }),
    useGetUserRoleAssignmentsKey: 'useGetUserRoleAssignmentsKey',
    UseGetUserRoleAssignmentsKeyFn: keyFn,
    ApiError: class ApiError extends Error {},
  };
});

describe('UserPermissionForm', () => {
  beforeEach(() => {
    assignRoleMock.mockClear();
    revokeRoleMock.mockClear();
    toastSuccessMock.mockClear();
    toastApiErrorMock.mockClear();
    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL;
    Object.assign(access, { granted: true, requests: 0, rolesFailures: 0, assignmentFailures: 0 });
  });

  it('explains the missing permission, without a Save and without asking for roles', async () => {
    access.granted = false;
    render(<UserPermissionForm user={{ id: 1 } as User} />, { wrapper: TestWrapper });

    expect(
      await screen.findByText('You need the permission “Manage User Roles” to change the roles of this user.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(access.requests).toBe(0);
  });

  it.each(['rolesFailures', 'assignmentFailures'] as const)(
    'offers a retry instead of the form when a load fails (%s), then shows the form',
    async (failing) => {
      access[failing] = 2;
      render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });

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
    render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    await userEvent.click(await screen.findByLabelText('Billing Manager'));
    // Saving asks for the assignments again.
    access.assignmentFailures = 1;
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(access.assignmentFailures).toBe(0));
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
    render(<UserPermissionForm user={{ id: 1 } as User} providersById={providersById} />, { wrapper: TestWrapper });

    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeEnabled());
    expect(screen.queryByText('Managed by SSO')).not.toBeInTheDocument();
    expect(screen.getByLabelText('System Administrator')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows current role assignments as checked', async () => {
    const user = { id: 7 } as User;
    render(<UserPermissionForm user={user} />, { wrapper: TestWrapper });

    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeChecked());
    expect(screen.getByLabelText('User Manager')).toBeChecked();
    // Catalog name, not the fixture's 'System Admin'
    expect(screen.getByLabelText('System Administrator')).not.toBeChecked();
    expect(screen.queryByLabelText('System Admin')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Billing Manager')).not.toBeChecked();
  });

  it('calls assignRole and revokeRole on save', async () => {
    const user = { id: 7 } as User;
    render(<UserPermissionForm user={user} />, { wrapper: TestWrapper });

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
    render(<UserPermissionForm user={{ id: 5 } as User} providersById={providersById} />, { wrapper: TestWrapper });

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
    render(<UserPermissionForm user={{ id: 5 } as User} />, { wrapper: TestWrapper });
    expect(
      await screen.findByText('Some roles are managed by oidc #10 and cannot be edited here.'),
    ).toBeInTheDocument();
  });

  it('falls back to a generic provider name when no SSO assignment can be named', async () => {
    // SSO-held Administrator alone also shows the banner
    currentUserRoles = [{ roleId: 5, source: 'sso', ssoProviderId: null, ssoProviderType: null, role: ROLES[4] }];
    render(<UserPermissionForm user={{ id: 5 } as User} />, { wrapper: TestWrapper });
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
    render(<UserPermissionForm user={{ id: 5 } as User} providersById={providersById} />, { wrapper: TestWrapper });
    expect(
      await screen.findByText('Some roles are managed by Corp, saml #11 and cannot be edited here.'),
    ).toBeInTheDocument();
  });

  it('shows a locked Administrator row with its SSO badge when held via SSO', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_WITH_SSO;
    render(<UserPermissionForm user={{ id: 5 } as User} />, { wrapper: TestWrapper });

    const admin = await screen.findByLabelText('Administrator');
    expect(admin).toBeDisabled();
    expect(admin).toBeChecked();
    expect(screen.getByText(/Via SSO: #10 · administrators/)).toBeInTheDocument();
    expect(screen.queryByText('SSO-managed roles')).not.toBeInTheDocument();
  });

  it('shows a manually held Administrator as a locked row with a reason and no banner', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL_ADMIN;
    render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });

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
    const view = render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    const userSwitch = await screen.findByLabelText('User');
    expect(userSwitch).toBeDisabled();
    expect(userSwitch).toBeChecked();
    expect(screen.getByText(/New accounts get this role automatically/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Administrator')).not.toBeInTheDocument();
    view.unmount();

    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL;
    render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    await screen.findByLabelText('Resource Manager');
    expect(screen.queryByLabelText('User')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Administrator')).not.toBeInTheDocument();
  });

  it('renders a System or Custom badge on every row, locked rows included', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_MANUAL_ADMIN;
    const { container } = render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });
    await screen.findByLabelText('Resource Manager');
    // Administrator (locked) + roles 1-4 are system roles; My Custom Role is custom
    expect(screen.getAllByText('System')).toHaveLength(5);
    expect(screen.getAllByText('Custom')).toHaveLength(1);
    expect(container.querySelector('[data-cy="user-permission-form-administrator-source"]')).toHaveTextContent(
      'System',
    );
    expect(container.querySelector('[data-cy="user-permission-form-my-custom-role-source"]')).toHaveTextContent(
      'Custom',
    );
    // chip stays out of the switch's accessible name
    expect(screen.getByLabelText('My Custom Role')).toBeInTheDocument();
  });

  it('locks a role held both manually and via SSO', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_BOTH;
    render(<UserPermissionForm user={{ id: 5 } as User} />, { wrapper: TestWrapper });
    await waitFor(() => expect(screen.getByLabelText('Resource Manager')).toBeDisabled());
    expect(screen.getByLabelText('Resource Manager')).toBeChecked();
    // one row, one SSO badge (the manual assignment adds none), and the banner
    expect(screen.getAllByLabelText('Resource Manager')).toHaveLength(1);
    expect(screen.getAllByText(/Via SSO/)).toHaveLength(1);
    expect(screen.getByText('Managed by SSO')).toBeInTheDocument();
  });

  it('disables Save when every row is locked', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_ALL_SSO;
    render(<UserPermissionForm user={{ id: 5 } as User} />, { wrapper: TestWrapper });
    await screen.findByLabelText('Administrator');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('never assigns or revokes locked rows or SSO-held roles on save', async () => {
    currentUserRoles = USER_ROLE_ASSIGNMENTS_SAVE_MIX;
    render(<UserPermissionForm user={{ id: 5 } as User} roleIdToAssign={5} />, { wrapper: TestWrapper });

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
    render(<UserPermissionForm user={{ id: 7 } as User} roleIdToAssign={roleId} />, { wrapper: TestWrapper });

    await userEvent.click(await screen.findByLabelText('Billing Manager'));
    expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(assignRoleMock).toHaveBeenCalledTimes(1));
    expect(assignRoleMock).toHaveBeenCalledWith({ path: { id: 7 }, body: { roleId: 4 } });
    expect(revokeRoleMock).not.toHaveBeenCalled();
  });

  it('preselects assignRoleId until the first save', async () => {
    render(<UserPermissionForm user={{ id: 7 } as User} roleIdToAssign={4} />, { wrapper: TestWrapper });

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
    render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });

    await userEvent.click(await screen.findByLabelText('Billing Manager'));
    await userEvent.click(screen.getByLabelText('Resource Manager'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByLabelText('Billing Manager')).not.toBeChecked());
    expect(screen.getByLabelText('Resource Manager')).not.toBeChecked();
    expect(screen.getByLabelText('User Manager')).toBeChecked();
    expect(toastApiErrorMock).toHaveBeenCalledTimes(1);
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });

  it('resets the switches to the server state when every change fails', async () => {
    assignRoleMock.mockRejectedValueOnce(new Error('You cannot grant a role whose permissions exceed your own'));
    render(<UserPermissionForm user={{ id: 7 } as User} />, { wrapper: TestWrapper });

    const billing = await screen.findByLabelText('Billing Manager');
    await userEvent.click(billing);
    expect(billing).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(assignRoleMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('Billing Manager')).not.toBeChecked());
  });
});
