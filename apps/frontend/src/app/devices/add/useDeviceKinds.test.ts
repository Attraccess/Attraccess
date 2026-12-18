import { expect, it } from 'vitest';
import { matchesDeviceKind, type DeviceKindEntry } from './useDeviceKinds';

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
