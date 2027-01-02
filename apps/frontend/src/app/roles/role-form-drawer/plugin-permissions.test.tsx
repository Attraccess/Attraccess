import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { RoleWithUsageDto } from '@attraccess/react-query-client';
import { RoleFormDrawer } from './index';

const state = vi.hoisted(() => ({ missing: new Set<string>(), update: vi.fn() }));
vi.mock('../../../components/licenseRefusal/useLicensedModules', () => ({
  useLicensedModules: () => ({ isSettled: true, isModuleLicensed: (module: string) => !state.missing.has(module) }),
}));
vi.mock('../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: (module: string) => ({ status: state.missing.has(module) ? 'missing' : 'licensed', refusal: null }),
}));

vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({}) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: () => true, hasPermissionKey: () => true }),
}));

const plugin = (pluginName: string, key: string, label: string, labelDe: string, categoryLabelDe: string) => ({
  key,
  label,
  labelDe,
  description: '',
  descriptionDe: null,
  category: `plugin:${pluginName}`,
  pluginName,
  categoryLabel: pluginName,
  categoryLabelDe,
});

vi.mock('@attraccess/react-query-client', () => ({
  useListRolesKey: 'roles',
  useListPermissions: () => ({
    data: [
      plugin('rabbitmq', 'rabbitmq.broker.read', 'View broker', 'Broker ansehen', 'RabbitMQ (DE)'),
      plugin('matter', 'matter.devices.read', 'View Matter devices', 'Matter-Geräte ansehen', 'Matter (DE)'),
      { key: 'billing.read', label: 'Read Billing', description: '', category: 'billing', pluginName: null },
      { key: 'billing.manage', label: 'Manage Billing', description: '', category: 'billing', pluginName: null },
      { key: 'resources.read', label: 'Read Resources', description: '', category: 'resources', pluginName: null },
    ],
  }),
  useCreateRole: () => ({ mutate: vi.fn() }),
  useUpdateRole: () => ({ mutate: state.update }),
}));

const originalLanguage = useTranslationState.getState().language;
afterEach(() => {
  cleanup();
  state.missing.clear();
  useTranslationState.getState().setLanguage(originalLanguage);
});

it('lists plugin categories after the core ones, sorted by plugin name, in the current language', async () => {
  useTranslationState.getState().setLanguage('de');
  const role = {
    id: 1,
    key: 'administrator',
    name: 'Administrator',
    description: '',
    isSystemManaged: true,
    rolePermissions: ['rabbitmq.broker.read', 'matter.devices.read', 'billing.read', 'resources.read'].map(
      (permissionKey) => ({ permissionKey }),
    ),
    userCount: 1,
  } as RoleWithUsageDto;

  render(<RoleFormDrawer isOpen onOpenChange={vi.fn()} role={role} />);

  await screen.findByText('Matter-Geräte ansehen');
  const readonly = document.querySelector('[data-cy="role-form-drawer-readonly-permissions"]') as HTMLElement;
  const headings = [...readonly.querySelectorAll('p')].map((element) => element.textContent);
  expect(headings.slice(-2)).toEqual(['Matter (DE)', 'RabbitMQ (DE)']);
  expect(headings.indexOf('Matter (DE)')).toBeGreaterThan(1);
  expect(screen.getByText('Broker ansehen')).toBeTruthy();
});

it('saves a hidden billing permission of the role along with the changes', async () => {
  useTranslationState.getState().setLanguage('en');
  state.missing.add('billing');
  const role = {
    id: 7,
    name: 'Treasurer',
    description: '',
    isSystemManaged: false,
    rolePermissions: [{ permissionKey: 'billing.manage' }],
    userCount: 0,
  } as unknown as RoleWithUsageDto;
  render(<RoleFormDrawer isOpen onOpenChange={vi.fn()} role={role} />);

  fireEvent.click(document.querySelector('[data-slot="autocomplete-indicator-button"]') as HTMLElement);
  const option = await screen.findByRole('option', { name: /Read Resources/ });
  expect(screen.queryByRole('option', { name: /Billing/ })).toBeNull();
  fireEvent.click(option);
  fireEvent.click(document.querySelector('[data-cy="role-form-drawer-save-button"]') as HTMLElement);

  const { body } = state.update.mock.calls[0][0] as { body: { permissionKeys: string[] } };
  expect([...body.permissionKeys].sort()).toEqual(['billing.manage', 'resources.read']);
});
