import '@testing-library/jest-dom/vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesSection } from './index';

import { failedQuery, retryingQuery } from '../../../../test-utils/failedQuery';
const hoisted = vi.hoisted(() => ({
  locale: 'en',
  rolesLoading: false,
  failure: undefined as object | undefined,
  hiddenPermissions: [] as string[],
  listPermissions: vi.fn(() => ({ data: [] })),
  roles: [
    {
      id: 1,
      key: 'custom-role',
      name: 'Custom role',
      description: null,
      isSystemManaged: false,
      rolePermissions: [],
      userCount: 0,
    },
  ],
}));

vi.mock('@attraccess/react-query-client', () => ({
  useListPermissions: hoisted.listPermissions,
  useListRoles: () =>
    hoisted.failure ?? {
      data: hoisted.rolesLoading ? undefined : hoisted.roles,
      isLoading: hoisted.rolesLoading,
    },
}));

vi.mock('../../../../components/permissionPicker/useShownPermissions', () => ({
  useShownPermissions: () => (key: string) => !hoisted.hiddenPermissions.includes(key),
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: ({ en, de }: { en: Record<string, unknown>; de: Record<string, unknown> }) => ({
      t: (key: string) => {
        const translations = hoisted.locale === 'de' ? de : en;
        const value = key.split('.').reduce<unknown>((current, part) => {
          if (current && typeof current === 'object' && part in current) {
            return (current as Record<string, unknown>)[part];
          }
          return undefined;
        }, translations);
        return typeof value === 'string' ? value : key;
      },
    }),
  }))()),
}));

vi.mock('../../../../hooks/useRbacCatalogTranslations', () => ({
  useRbacCatalogTranslations: () => ({
    permissionLabel: (permission: { key: string }) => permission.key,
    roleName: (role: { name: string }) => role.name,
    roleDescription: (role: { description: string | null }) => role.description ?? '',
  }),
}));

vi.mock('../../components/SettingsSection', () => ({
  SettingsSection: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));

vi.mock('../../../roles/role-form-drawer', () => ({ RoleFormDrawer: () => null }));
vi.mock('../../../roles/delete-role-modal', () => ({ DeleteRoleModal: () => null }));

describe('RolesSection', () => {
  beforeEach(() => {
    hoisted.locale = 'en';
    hoisted.rolesLoading = false;
    hoisted.failure = undefined;
    hoisted.hiddenPermissions = [];
    hoisted.listPermissions.mockClear();
  });

  it('requests the permission catalog in parallel with the roles, not after them', () => {
    hoisted.rolesLoading = true;
    render(
      <MemoryRouter>
        <RolesSection />
      </MemoryRouter>,
    );

    expect(document.querySelector('[data-cy="role-source-chip-custom-role"]')).toBeNull();
    expect(hoisted.listPermissions).toHaveBeenCalled();
  });

  it('updates collection row cells when the UI language changes', () => {
    const renderRolesSection = () => (
      <MemoryRouter>
        <RolesSection />
      </MemoryRouter>
    );
    const { rerender } = render(renderRolesSection());
    const sourceChip = () => document.querySelector('[data-cy="role-source-chip-custom-role"]');

    expect(sourceChip()).toHaveTextContent('Custom');

    hoisted.locale = 'de';
    rerender(renderRolesSection());

    expect(sourceChip()).toHaveTextContent('Eigene');
  });

  it('does not count the permissions of a missing module', () => {
    const [role] = hoisted.roles;
    hoisted.roles = [
      { ...role, rolePermissions: [{ permissionKey: 'resources.read' }, { permissionKey: 'billing.read' }] as never[] },
    ];
    hoisted.hiddenPermissions = ['billing.read'];
    render(
      <MemoryRouter>
        <RolesSection />
      </MemoryRouter>,
    );
    expect(document.querySelector('[data-cy="roles-table-permissions-custom-role"]')).toHaveTextContent(/^1$/);
    hoisted.roles = [role];
  });

  it('shows that the roles could not be loaded, with a retry', () => {
    const failure = failedQuery();
    hoisted.failure = failure;
    const { getByText, getByRole } = render(
      <MemoryRouter>
        <RolesSection />
      </MemoryRouter>,
    );
    expect(getByText('Could not load the entries')).toBeInTheDocument();
    getByRole('button', { name: 'Retry' }).click();
    expect(failure.refetch).toHaveBeenCalled();
  });

  it('keeps the error while a retry runs', () => {
    const page = () => (
      <MemoryRouter>
        <RolesSection />
      </MemoryRouter>
    );
    hoisted.failure = failedQuery();
    const { getByText, getByRole, rerender } = render(page());
    hoisted.failure = retryingQuery();
    rerender(page());
    expect(getByText('Could not load the entries')).toBeInTheDocument();
    expect(getByRole('button', { name: 'Retry' })).toHaveAttribute('data-pending', 'true');
  });
});
