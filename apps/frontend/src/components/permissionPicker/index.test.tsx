import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Permission } from '@attraccess/react-query-client';
import { PermissionPicker } from './index';
const missingModules = vi.hoisted(() => new Set<string>());
vi.mock('../licenseRefusal/useLicensedModules', () => ({
  useLicensedModules: () => ({ isSettled: true, isModuleLicensed: (module: string) => !missingModules.has(module) }),
}));

const core = { pluginName: null, labelDe: null, descriptionDe: null, categoryLabel: null, categoryLabelDe: null };
const permissions = [
  { key: 'resources.read', label: 'Read resources', description: 'View resource details', category: 'resources' },
  { key: 'resources.update', label: 'Edit resources', description: 'Edit resource details', category: 'resources' },
  { key: 'users.read', label: 'Read users', description: 'View accounts', category: 'users' },
].map((permission) => ({ ...core, ...permission })) as Permission[];
afterEach(() => {
  cleanup();
  missingModules.clear();
});
function Picker({
  changed,
  presentation = 'drawer',
}: {
  changed: (value: string[]) => void;
  presentation?: 'drawer' | 'autocomplete';
}) {
  const [selected, setSelected] = useState(new Set(['resources.read']));
  return (
    <PermissionPicker
      permissions={permissions}
      selectedKeys={selected}
      disabledKeys={['resources.read']}
      onChange={(keys) => {
        const next = Array.from(keys, String);
        setSelected(new Set(next));
        changed(next);
      }}
      label="Permissions"
      placeholder="Choose permissions"
      searchPlaceholder="Search permissions"
      emptyMessage="No matching permissions"
      lockedHint="Inherited permissions are locked"
      permissionLabel={(p) => p.label}
      permissionDescription={(p) => p.description}
      permissionCategory={(c) => c}
      presentation={presentation}
      drawerTitle="Edit permissions"
      drawerApplyLabel="Apply"
      drawerCancelLabel="Cancel"
      drawerSelectCategoryLabel="Select category"
      drawerClearCategoryLabel="Clear category"
    />
  );
}
it('keeps edits local until Apply and preserves inherited permissions during category changes', async () => {
  const changed = vi.fn();
  render(<Picker changed={changed} />);
  fireEvent.click(screen.getByRole('button', { name: 'Permissions' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: /resources/ }));
  const locked = within(dialog).getByRole('checkbox', { name: /^Read resources/ }) as HTMLInputElement;
  expect(locked.disabled).toBe(true);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Select category' }));
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear category' }));
  expect(locked.checked).toBe(true);
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /^Edit resources/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
  expect(changed).toHaveBeenCalledExactlyOnceWith(['resources.read', 'resources.update']);
});
it('discards cancelled drafts and reopens with the saved selection', async () => {
  const changed = vi.fn();
  render(<Picker changed={changed} />);
  fireEvent.click(screen.getByRole('button', { name: 'Permissions' }));
  let dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: /resources/ }));
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /^Edit resources/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Permissions' }));
  dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: /resources/ }));
  expect((within(dialog).getByRole('checkbox', { name: /^Edit resources/ }) as HTMLInputElement).checked).toBe(false);
});
it('filters autocomplete options and retains locked selections', async () => {
  const changed = vi.fn();
  render(<Picker changed={changed} presentation="autocomplete" />);
  fireEvent.click(screen.getByRole('button', { name: /Permissions/ }));
  const search = await screen.findByPlaceholderText('Search permissions');
  expect(screen.getByText('Inherited permissions are locked')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'Edit resources' } });
  const option = await screen.findByRole('option', { name: /Edit resources/ });
  fireEvent.click(option);
  expect(changed).toHaveBeenLastCalledWith(['resources.read', 'resources.update']);
});
it('names each removable permission tag once and removes only that tag', async () => {
  const changed = vi.fn();
  render(<Picker changed={changed} presentation="autocomplete" />);
  fireEvent.click(screen.getByRole('button', { name: /Permissions/ }));
  fireEvent.click(await screen.findByRole('option', { name: /Edit resources/ }));
  // React Aria would add the tag's own name a second time ("Remove Edit resources Edit resources").
  const remove = await screen.findByRole('button', { name: 'Remove Edit resources' });
  expect(screen.queryByRole('button', { name: /Remove Read resources/ })).toBeNull();
  fireEvent.click(remove);
  expect(changed).toHaveBeenLastCalledWith(['resources.read']);
});
it('hides the permissions of a missing module and keeps the selected ones on every change', async () => {
  missingModules.add('billing');
  const changed = vi.fn();
  const billing = { ...core, key: 'billing.read', label: 'Read billing', description: 'View', category: 'users' };
  render(
    <PermissionPicker
      permissions={[...permissions, billing as Permission]}
      selectedKeys={new Set(['billing.read'])}
      onChange={(keys) => changed(Array.from(keys, String))}
      label="Permissions"
      placeholder="Choose permissions"
      searchPlaceholder="Search permissions"
      emptyMessage="No matching permissions"
      lockedHint="Inherited permissions are locked"
      permissionLabel={(p) => p.label}
      permissionDescription={(p) => p.description}
      permissionCategory={(c) => c}
      presentation="autocomplete"
      drawerTitle="Edit permissions"
      drawerApplyLabel="Apply"
      drawerCancelLabel="Cancel"
      drawerSelectCategoryLabel="Select category"
      drawerClearCategoryLabel="Clear category"
    />,
  );
  expect(screen.queryByText('Read billing')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Permissions/ }));
  fireEvent.click(await screen.findByRole('option', { name: /Edit resources/ }));
  expect(screen.queryByRole('option', { name: /Read billing/ })).toBeNull();
  expect(changed).toHaveBeenLastCalledWith(['resources.update', 'billing.read']);
});
