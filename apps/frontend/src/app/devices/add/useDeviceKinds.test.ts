import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { matchesDeviceKind, useDeviceKinds, type DeviceKindEntry } from './useDeviceKinds';

const loaded = vi.hoisted(() => ({ providers: [] as string[] }));
vi.mock('../ui/useDeviceUiAuth', () => ({ useDeviceUiAuth: () => null }));
vi.mock('../ui/useDeviceUis', () => ({
  useDeviceUis: () => loaded.providers.map((provider) => ({ ui: { provider, kinds: [{ provider }] } })),
}));

const entry = (name: string, description: string, keywords?: string[]) =>
  ({
    owner: {},
    kind: { provider: 'x', name, description, icon: null, keywords, render: () => null },
  }) as unknown as DeviceKindEntry;

it('finds a kind by every search word in its name, description or keywords', () => {
  const shelly = entry('Shelly', 'On your network or new over Bluetooth', ['gen2']);
  expect(matchesDeviceKind(shelly, 'shelly gen2')).toBe(true);
  expect(matchesDeviceKind(shelly, 'bluetooth')).toBe(true);
  expect(matchesDeviceKind(shelly, 'shelly zigbee')).toBe(false);
  expect(matchesDeviceKind(shelly, '   ')).toBe(true);
});

it('lists the kinds in the same order, whichever plugin loaded first', () => {
  const expected = ['http', 'mqtt', 'companion', 'matter', 'shelly', 'printers', 'wago', 'another', 'zigbee'];
  for (const providers of [
    ['http', 'mqtt', 'companion', 'zigbee', 'wago', 'printers', 'another', 'shelly', 'matter'],
    ['http', 'mqtt', 'companion', 'shelly', 'matter', 'another', 'printers', 'wago', 'zigbee'],
  ]) {
    loaded.providers = providers;
    expect(renderHook(() => useDeviceKinds()).result.current.map(({ kind }) => kind.provider)).toEqual(expected);
  }
});
