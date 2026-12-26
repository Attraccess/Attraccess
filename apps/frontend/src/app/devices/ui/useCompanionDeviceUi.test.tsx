import '@testing-library/jest-dom/vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import usePluginState from '../../plugins/plugin.state';
import { matchesDeviceKind, useDeviceKinds } from '../add/useDeviceKinds';
import { useCompanionDeviceUi } from './useCompanionDeviceUi';

const state = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, effectivePermissions: state.permissions }, hasPermission: () => false }),
}));
vi.mock('../companion/AddCompanionDevice', () => ({
  AddCompanionDevice: ({ onAdded }: { onAdded: (id: string) => void }) => (
    <button onClick={() => onAdded('5')}>The add page</button>
  ),
}));
vi.mock('../companion/CompanionSettings', () => ({
  CompanionSettings: ({ deviceId }: { deviceId: string }) => <p>Settings of {deviceId}</p>,
}));

const offered = () =>
  renderHook(() => useDeviceKinds()).result.current.find(({ kind }) => kind.provider === 'companion');

beforeEach(() => usePluginState.setState({ plugins: [], isInitialized: true }));
afterEach(cleanup);

it('offers Companion PCs under "Add device" only with the permission for the downloads', () => {
  state.permissions = ['resources.update'];
  expect(offered()).toBeUndefined();
  state.permissions = ['resources.update', 'system.settings.manage'];
  expect(offered()).toBeDefined();
});

it.each(['pc', 'windows', 'mac', 'linux', 'companion', 'ipad'])('is found by "%s"', (search) => {
  state.permissions = ['system.settings.manage'];
  const entry = offered();
  expect(entry && matchesDeviceKind(entry, search)).toBe(true);
});

it('brings the add page and the settings of a PC', () => {
  const { kinds, sections } = renderHook(() => useCompanionDeviceUi()).result.current;
  const onAdded = vi.fn();
  render(kinds[0].render({ onAdded, onCancel: vi.fn() } as never) as ReactElement);
  screen.getByRole('button', { name: 'The add page' }).click();
  expect(onAdded).toHaveBeenCalledWith('5');
  render(sections?.[0].render({ deviceId: '7', onSaved: vi.fn() } as never) as ReactElement);
  expect(screen.getByText('Settings of 7')).toBeInTheDocument();
});
