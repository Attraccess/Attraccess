import { renderHook, act } from '@testing-library/react';
import { ApiError, UseDevicesGetOneKeyFn, type DeviceDetailsDto } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DeviceLiveUpdate } from '../../../utils/live-updates/types';
import { ATTENTION_REFRESH_MS, useDeviceLive } from './useDeviceLive';

interface LiveOptions {
  enabled: boolean;
  onUpdate: (update: DeviceLiveUpdate) => void;
  onReconnect: () => void;
  onUnavailable: () => void;
}
interface QueryOptions {
  refetchInterval: (query: { state: { dataUpdateCount: number } }) => number | false;
  retry: (failures: number, error: unknown) => boolean;
}
const live = vi.hoisted(() => ({
  options: undefined as unknown as LiveOptions,
  query: undefined as unknown as QueryOptions,
  result: {} as { data?: unknown; error?: unknown },
}));
vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (options: LiveOptions) => {
    live.options = options;
  },
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetOne: (_args: unknown, _key: unknown, options: QueryOptions) => {
    live.query = options;
    return live.result;
  },
}));

const device = {
  health: { state: 'online' },
  parts: [{ key: 'main', states: [{ key: 'power', reading: { available: true, value: 1 } }] }],
} as unknown as DeviceDetailsDto;
const values = (value: number) =>
  ({
    eventType: 'values',
    health: { state: 'offline', reason: null, since: null },
    interrupted: null,
    readings: [{ part: 'main', state: 'power', reading: { available: true, value } }],
  }) as unknown as DeviceLiveUpdate;
const event = (name: string): DeviceLiveUpdate => ({
  eventType: 'event',
  part: 'main',
  event: name,
  data: {},
  observedAt: '',
  missed: false,
});
const later = { state: { dataUpdateCount: 9 } };

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (next: DocumentVisibilityState) => {
  visibility = next;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};
beforeEach(() => {
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  live.result = { data: device, error: null };
});
afterEach(() => vi.restoreAllMocks());

function setup() {
  const client = new QueryClient();
  const key = UseDevicesGetOneKeyFn({ path: { provider: 'shelly', deviceId: 'd1' } });
  client.setQueryData(key, device);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(({ deviceId }) => useDeviceLive('shelly', deviceId), {
    wrapper,
    initialProps: { deviceId: 'd1' },
  });
  return { client, key, hook };
}

it('merges pushed values and health into the loaded device', () => {
  const { client, key, hook } = setup();
  act(() => live.options.onUpdate(values(2)));
  const merged = client.getQueryData<DeviceDetailsDto>(key);
  expect(merged?.health).toEqual({ state: 'offline', reason: null, since: null });
  expect(merged?.parts[0].states[0].reading).toEqual({ available: true, value: 2 });
  expect(hook.result.current.isLive).toBe(true);
});

it('takes over what needs attention when it is told, and keeps it otherwise', () => {
  const { client, key } = setup();
  const attention = [{ key: 'ipad_cannot_lock', severity: 'danger', text: { en: 'Cannot lock', de: '' } }];
  const shown = () => client.getQueryData<DeviceDetailsDto>(key)?.attention;
  act(() => live.options.onUpdate({ ...values(2), attention } as DeviceLiveUpdate));
  expect(shown()).toEqual(attention);
  act(() => live.options.onUpdate(values(3)));
  expect(shown()).toEqual(attention);
  act(() => live.options.onUpdate({ ...values(3), attention: [] } as DeviceLiveUpdate));
  expect(shown()).toEqual([]);
});

it('keeps only the latest events, newest first', () => {
  const { hook } = setup();
  for (let index = 0; index < 12; index++) act(() => live.options.onUpdate(event(`e${index}`)));
  expect(hook.result.current.events).toHaveLength(10);
  expect(hook.result.current.events[0].event).toBe('e11');
});

it('asks again only while it is not live, and again once the connection is gone', () => {
  const { hook } = setup();
  expect(live.query.refetchInterval(later)).toBe(15_000);
  act(() => live.options.onReconnect());
  expect(hook.result.current.isLive).toBe(true);
  expect(live.query.refetchInterval(later)).toBe(false);
  act(() => live.options.onUnavailable());
  expect(hook.result.current.isLive).toBe(false);
  expect(live.query.refetchInterval(later)).toBe(15_000);
});

it('starts with no events and not live when the page shows another device', () => {
  const { hook } = setup();
  act(() => live.options.onUpdate(event('press')));
  expect(hook.result.current.isLive).toBe(true);
  hook.rerender({ deviceId: 'd2' });
  expect(hook.result.current.events).toEqual([]);
  expect(hook.result.current.isLive).toBe(false);
  act(() => live.options.onUpdate(event('other')));
  expect(hook.result.current.events.map(({ event: name }) => name)).toEqual(['other']);
});

it('stops observing the device while the browser tab is hidden, and is live again only once answered', () => {
  const { hook } = setup();
  act(() => live.options.onReconnect());
  setVisibility('hidden');
  expect(live.options.enabled).toBe(false);
  expect(hook.result.current.isLive).toBe(false);
  setVisibility('visible');
  expect(live.options.enabled).toBe(true);
  expect(hook.result.current.isLive).toBe(false);
  act(() => live.options.onUpdate(values(3)));
  expect(hook.result.current.isLive).toBe(true);
});

it('does not observe a device that is gone, and does not ask again for it', () => {
  const gone = new ApiError({} as never, { status: 404 } as never, 'Not Found');
  live.result = { data: undefined, error: gone };
  const { hook } = setup();
  expect(hook.result.current.isGone).toBe(true);
  expect(live.options.enabled).toBe(false);
  expect(live.query.retry(0, gone)).toBe(false);
  expect(live.query.retry(1, new Error('offline'))).toBe(true);
  expect(live.query.retry(2, new Error('offline'))).toBe(false);
});

it('asks for the device again after it was renamed where it comes from', () => {
  vi.useFakeTimers();
  try {
    const { client, key } = setup();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const renamed = { ...values(1), health: { state: 'online', reason: undefined, since: null }, name: 'New name' };
    act(() => live.options.onUpdate(renamed as unknown as DeviceLiveUpdate));
    act(() => void vi.advanceTimersByTime(ATTENTION_REFRESH_MS));
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: key, exact: true });
  } finally {
    vi.useRealTimers();
  }
});

it('asks for the device again after news, for the notes a live update does not carry, but not for every report', () => {
  vi.useFakeTimers();
  try {
    const { client, key } = setup();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const unchanged = { ...values(1), health: { state: 'online', reason: undefined, since: null } };
    act(() => live.options.onUpdate(unchanged as unknown as DeviceLiveUpdate));
    act(() => void vi.advanceTimersByTime(ATTENTION_REFRESH_MS));
    expect(invalidate).not.toHaveBeenCalled();
    act(() => live.options.onUpdate(values(2)));
    act(() => live.options.onUpdate(values(3)));
    expect(invalidate).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(ATTENTION_REFRESH_MS));
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: key, exact: true });
  } finally {
    vi.useRealTimers();
  }
});

it('asks for the device at once when a part it does not know reports, then only every few seconds', () => {
  vi.useFakeTimers();
  try {
    const { client, key } = setup();
    client.setQueryData(key, { ...device, parts: [] });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    act(() => live.options.onUpdate(values(1)));
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: key, exact: true });
    act(() => live.options.onUpdate(values(2)));
    act(() => live.options.onUpdate(values(3)));
    expect(invalidate).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(ATTENTION_REFRESH_MS));
    expect(invalidate).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('asks at once again for the next part that appears', () => {
  const { client, key } = setup();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const unchanged = { ...values(1), health: { state: 'online', reason: undefined, since: null } };
  const withoutParts = () => client.setQueryData(key, { ...device, parts: [] });
  withoutParts();
  act(() => live.options.onUpdate(unchanged as unknown as DeviceLiveUpdate));
  client.setQueryData(key, device);
  act(() => live.options.onUpdate(unchanged as unknown as DeviceLiveUpdate));
  expect(invalidate).toHaveBeenCalledTimes(1);
  withoutParts();
  act(() => live.options.onUpdate(unchanged as unknown as DeviceLiveUpdate));
  expect(invalidate).toHaveBeenCalledTimes(2);
});
