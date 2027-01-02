import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useDeviceFilters } from './useDeviceFilters';

const ui = (provider: string, providerName: string) => ({ ui: { provider, providerName, kinds: [] } });
vi.mock('../ui/useDeviceUis', () => ({
  useDeviceUis: () => [
    ui('http', 'HTTP device'),
    ui('mqtt', 'MQTT device'),
    ui('cesentry', 'CESentry'),
    ui('shelly', 'Shelly'),
    ui('wago', 'WAGO'),
    ui('matter', 'Matter'),
    ui('companion', 'Companion'),
  ],
}));

it('finds an iPad whose app is closed as "App not open", not as asleep', () => {
  const { result } = renderHook(() => useDeviceFilters([]));
  const health = result.current.find(({ id }) => id === 'health') as unknown as {
    matches: (device: object, value: string) => boolean;
  };
  const closed = { health: { state: 'sleeping', reason: 'ipad_app_closed' }, missing: null };
  expect(health.matches(closed, 'appClosed')).toBe(true);
  expect(health.matches(closed, 'sleeping')).toBe(false);
});

const optionsOf = (devices: object[]) => {
  const { result } = renderHook(() => useDeviceFilters(devices as never));
  const [provider] = result.current as { options: readonly { label: string }[] }[];
  return provider.options.map(({ label }) => label);
};

it('offers every installed kind in a fixed order, before any device of it is added', () => {
  expect(optionsOf([])).toEqual([
    'All',
    'HTTP device',
    'MQTT device',
    'Companion',
    'Matter',
    'Shelly',
    'WAGO',
    'CESentry',
  ]);
});

it('keeps the provider of a device whose plugin is gone on offer, after the installed ones', () => {
  expect(optionsOf([{ provider: 'gone', providerName: 'Gone plugin' }]).at(-1)).toBe('Gone plugin');
});
