import { renderHook, act } from '@testing-library/react';
import { UseDevicesGetOneKeyFn, type DeviceDetailsDto } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useDeviceLive } from './useDeviceLive';

const live = vi.hoisted(() => ({ options: undefined as undefined | Record<string, (...args: never[]) => void> }));
vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (options: Record<string, (...args: never[]) => void>) => {
    live.options = options;
  },
}));

const device = {
  health: { state: 'online' },
  parts: [{ key: 'main', states: [{ key: 'power', reading: { available: true, value: 1 } }] }],
} as unknown as DeviceDetailsDto;

function setup() {
  const client = new QueryClient();
  const key = UseDevicesGetOneKeyFn({ path: { provider: 'shelly', deviceId: 'd1' } });
  client.setQueryData(key, device);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useDeviceLive('shelly', 'd1', true), { wrapper });
  return { client, key, hook };
}

it('merges pushed values and health into the loaded device', () => {
  const { client, key, hook } = setup();
  act(() =>
    live.options?.onUpdate({
      eventType: 'state',
      health: { state: 'offline' },
      readings: [{ part: 'main', state: 'power', reading: { available: true, value: 2 } }],
    } as never),
  );
  const merged = client.getQueryData<DeviceDetailsDto>(key);
  expect(merged?.health).toEqual({ state: 'offline' });
  expect(merged?.parts[0].states[0].reading).toEqual({ available: true, value: 2 });
  expect(hook.result.current.isLive).toBe(true);
});

it('keeps only the latest events, newest first', () => {
  const { hook } = setup();
  for (let index = 0; index < 12; index++)
    act(() =>
      live.options?.onUpdate({
        eventType: 'event',
        part: 'main',
        event: `e${index}`,
        data: {},
        observedAt: '',
        missed: false,
      } as never),
    );
  expect(hook.result.current.events).toHaveLength(10);
  expect(hook.result.current.events[0].event).toBe('e11');
});

it('is not live once the connection is unavailable', () => {
  const { hook } = setup();
  act(() => live.options?.onReconnect());
  expect(hook.result.current.isLive).toBe(true);
  act(() => live.options?.onUnavailable());
  expect(hook.result.current.isLive).toBe(false);
});
