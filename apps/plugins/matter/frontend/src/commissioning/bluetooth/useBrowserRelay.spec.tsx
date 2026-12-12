import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatterApiError } from '../../matterApi';
import type { RelayAnswer, RelayDownstream } from './bluetoothApi';
import { MATTER_C1, MATTER_C2, MATTER_C3, toBase64 } from './matterServiceData';
import type { MatterBluetoothDevice } from './webBluetoothTypes';

const live = vi.hoisted(() => ({
  options: undefined as
    | undefined
    | { enabled: boolean; identifier?: string; onUpdate(message: RelayDownstream): void; onUnavailable?: () => void },
}));
vi.mock('@attraccess/plugins-frontend-sdk', () => ({
  usePluginLiveUpdates: (options: typeof live.options) => {
    live.options = options;
  },
  createPluginApiClient: () => ({ fetch: async () => new Response(null) }),
}));
const api = vi.hoisted(() => ({
  answers: [] as RelayAnswer[],
  relayAnswer: vi.fn(async (_relayId: string, answer: RelayAnswer, _signal?: AbortSignal) => {
    api.answers.push(answer);
    return null;
  }),
  relayReady: vi.fn(async () => null),
  relayHeartbeat: vi.fn(async () => null),
}));
vi.mock('./bluetoothApi', () => api);

const { useBrowserRelay, RELAY_HEARTBEAT_MS } = await import('./useBrowserRelay');

/** A Web Bluetooth device with the Matter service; what it does is scripted by the test. */
class FakeCharacteristic extends EventTarget {
  value?: DataView;
  written: number[][] = [];
  failWrite = false;
  /** GATT operations across the device, in order. */
  order: string[] = [];
  constructor(private readonly readBytes = Uint8Array.of(0x15, 0x18)) {
    super();
  }
  async writeValueWithResponse(value: BufferSource) {
    if (this.failWrite) throw new Error('GATT operation failed');
    this.order.push('write');
    this.written.push([...new Uint8Array(value as ArrayBuffer)]);
  }
  async readValue() {
    return new DataView(this.readBytes.buffer);
  }
  async startNotifications() {
    this.order.push('subscribe');
    return this;
  }
  async stopNotifications() {
    return this;
  }
  indicate(bytes: number[]) {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

function fakeDevice(options: { failConnect?: boolean } = {}) {
  const c1 = new FakeCharacteristic();
  const c2 = new FakeCharacteristic();
  const c3 = new FakeCharacteristic();
  c2.order = c1.order;
  const device = new EventTarget() as EventTarget & MatterBluetoothDevice & { gatt: { connected: boolean } };
  const characteristics: Record<string, FakeCharacteristic> = { [MATTER_C1]: c1, [MATTER_C2]: c2, [MATTER_C3]: c3 };
  const gatt = {
    connected: false,
    disconnects: 0,
    async connect() {
      if (options.failConnect) throw new Error('out of range');
      gatt.connected = true;
      return gatt;
    },
    disconnect() {
      gatt.connected = false;
      gatt.disconnects += 1;
    },
    async getPrimaryService() {
      return { getCharacteristic: async (uuid: string) => characteristics[uuid] };
    },
  };
  Object.assign(device, { id: 'device-1', gatt });
  /** The device goes away on its own. */
  const drop = () => {
    gatt.connected = false;
    device.dispatchEvent(new Event('gattserverdisconnected'));
  };
  return { device, gatt, c1, c2, drop };
}

const request = (id: number, op: 'connect' | 'read' | 'disconnect' | 'write', value?: Uint8Array): RelayDownstream => ({
  type: 'request',
  id,
  request: op === 'write' ? { op, value: toBase64(value ?? new Uint8Array(4)) } : { op },
});

const downstream = (message: RelayDownstream) => act(() => live.options?.onUpdate(message));

describe('useBrowserRelay', () => {
  beforeEach(() => {
    api.answers.length = 0;
    vi.clearAllMocks();
  });
  afterEach(() => vi.useRealTimers());

  it('stays off without a relay or a device', () => {
    renderHook(() => useBrowserRelay(null, null));
    expect(live.options?.enabled).toBe(false);
    act(() => live.options?.onUpdate({ type: 'hello' }));
    expect(api.relayReady).not.toHaveBeenCalled();
  });

  it('says ready on hello and carries every GATT request in order, indications in between', async () => {
    const { device, c1, c2 } = fakeDevice();
    renderHook(() => useBrowserRelay('relay-1', device));
    expect(live.options).toMatchObject({ enabled: true, identifier: 'relay-1' });
    downstream({ type: 'hello' });
    expect(api.relayReady).toHaveBeenCalledWith('relay-1');

    downstream(request(1, 'connect'));
    downstream(request(2, 'write', Uint8Array.of(0x65, 1, 2, 3)));
    downstream(request(3, 'read'));
    await waitFor(() => expect(api.answers).toHaveLength(3));
    c2.indicate([5, 6, 7, 8]);
    downstream(request(4, 'disconnect'));
    await waitFor(() => expect(api.answers).toHaveLength(5));
    expect(api.answers).toEqual([
      { type: 'result', id: 1, mtu: 247 },
      { type: 'result', id: 2 },
      { type: 'result', id: 3, value: toBase64(Uint8Array.of(0x15, 0x18)) },
      { type: 'indication', value: toBase64(Uint8Array.of(5, 6, 7, 8)) },
      { type: 'result', id: 4 },
    ]);
    expect(c1.written).toEqual([[0x65, 1, 2, 3]]);
  });

  it('subscribes to C2 only after the first write, once: a device ignores an earlier subscription', async () => {
    const { device, c1 } = fakeDevice();
    renderHook(() => useBrowserRelay('relay-1', device));
    downstream(request(1, 'connect'));
    await waitFor(() => expect(api.answers).toHaveLength(1));
    expect(c1.order).toEqual([]);
    downstream(request(2, 'write'));
    downstream(request(3, 'write'));
    await waitFor(() => expect(api.answers).toHaveLength(3));
    expect(c1.order).toEqual(['write', 'subscribe', 'write']);
  });

  it('answers a failed step with its cause', async () => {
    const unreachable = fakeDevice({ failConnect: true });
    renderHook(() => useBrowserRelay('relay-2', unreachable.device));
    downstream(request(1, 'connect'));
    await waitFor(() => expect(api.answers).toEqual([{ type: 'failed', id: 1, reason: 'out_of_range' }]));

    api.answers.length = 0;
    const flaky = fakeDevice();
    renderHook(() => useBrowserRelay('relay-3', flaky.device));
    downstream(request(1, 'read'));
    downstream(request(2, 'connect'));
    await waitFor(() => expect(api.answers).toHaveLength(2));
    flaky.c1.failWrite = true;
    downstream(request(3, 'write'));
    await waitFor(() => expect(api.answers).toHaveLength(3));
    expect(api.answers[0]).toEqual({ type: 'failed', id: 1, reason: 'browser_failed' });
    expect(api.answers[2]).toEqual({ type: 'failed', id: 3, reason: 'browser_failed' });
  });

  it('reports the device going away as lost, once', async () => {
    const { device, drop } = fakeDevice();
    renderHook(() => useBrowserRelay('relay-4', device));
    downstream(request(1, 'connect'));
    await waitFor(() => expect(api.answers).toHaveLength(1));
    drop();
    drop();
    await waitFor(() => expect(api.answers).toHaveLength(2));
    expect(api.answers[1]).toEqual({ type: 'lost', reason: 'disconnected' });
  });

  it('sends heartbeats, and leaving the page reports the browser gone and disconnects', async () => {
    vi.useFakeTimers();
    const { device, gatt } = fakeDevice();
    const { unmount } = renderHook(() => useBrowserRelay('relay-5', device));
    await act(async () => vi.advanceTimersByTime(RELAY_HEARTBEAT_MS * 2 + 10));
    expect(api.relayHeartbeat).toHaveBeenCalledTimes(2);
    downstream(request(1, 'connect'));
    await act(async () => vi.advanceTimersByTime(0));
    unmount();
    await act(async () => vi.advanceTimersByTime(0));
    expect(api.answers.at(-1)).toEqual({ type: 'lost', reason: 'browser_gone' });
    expect(gatt.disconnects).toBe(1);
    await act(async () => vi.advanceTimersByTime(RELAY_HEARTBEAT_MS * 2));
    expect(api.relayHeartbeat).toHaveBeenCalledTimes(2);
  });

  it('releases the device on release and when live updates are unavailable, without reporting a loss', async () => {
    const released = fakeDevice();
    renderHook(() => useBrowserRelay('relay-6', released.device));
    downstream(request(1, 'connect'));
    await waitFor(() => expect(api.answers).toHaveLength(1));
    downstream({ type: 'release' });
    expect(released.gatt.disconnects).toBe(1);

    const offline = fakeDevice();
    const { unmount } = renderHook(() => useBrowserRelay('relay-7', offline.device));
    downstream(request(1, 'connect'));
    await waitFor(() => expect(api.answers).toHaveLength(2));
    act(() => live.options?.onUnavailable?.());
    unmount();
    expect(offline.gatt.disconnects).toBe(1);
    expect(api.answers.filter((answer) => answer.type === 'lost')).toEqual([]);
  });

  it('sends each answer with a timeout and tries a failed one once more', async () => {
    const { device } = fakeDevice();
    renderHook(() => useBrowserRelay('relay-8', device));
    api.relayAnswer.mockRejectedValueOnce(new MatterApiError('offline', 0, 'network'));
    downstream(request(1, 'connect'));
    await waitFor(() => expect(api.answers).toEqual([{ type: 'result', id: 1, mtu: 247 }]));
    expect(api.relayAnswer).toHaveBeenCalledTimes(2);
    expect(api.relayAnswer.mock.calls[0][2]).toBeInstanceOf(AbortSignal);
    downstream(request(2, 'read'));
    await waitFor(() => expect(api.answers).toHaveLength(2));
  });

  it('breaks the relay when an answer cannot be delivered: releases the device and sends nothing more', async () => {
    vi.useFakeTimers();
    const { device, gatt, c2 } = fakeDevice();
    renderHook(() => useBrowserRelay('relay-9', device));
    downstream(request(1, 'connect'));
    await act(async () => vi.advanceTimersByTime(0));
    expect(api.answers).toHaveLength(1);
    // An indication is never posted twice: the first POST may have arrived, and a copy would break BTP.
    api.relayAnswer.mockRejectedValueOnce(new MatterApiError('offline', 0, 'network'));
    c2.indicate([1, 2, 3]);
    await act(async () => vi.advanceTimersByTime(0));
    expect(gatt.disconnects).toBe(1);
    const calls = api.relayAnswer.mock.calls.length;
    expect(calls).toBe(2);

    c2.indicate([4, 5, 6]);
    downstream(request(2, 'read'));
    await act(async () => vi.advanceTimersByTime(RELAY_HEARTBEAT_MS * 2));
    expect(api.relayAnswer).toHaveBeenCalledTimes(calls);
    expect(api.relayHeartbeat).not.toHaveBeenCalled();
    expect(api.answers.filter((answer) => answer.type === 'lost')).toEqual([]);
  });

  it('does not retry a refused answer', async () => {
    const { device, gatt } = fakeDevice();
    renderHook(() => useBrowserRelay('relay-10', device));
    downstream(request(1, 'connect'));
    await waitFor(() => expect(api.answers).toHaveLength(1));
    api.relayAnswer.mockRejectedValueOnce(new MatterApiError('gone', 404, 'relay_not_found'));
    downstream(request(2, 'read'));
    await waitFor(() => expect(gatt.disconnects).toBe(1));
    expect(api.relayAnswer).toHaveBeenCalledTimes(2);
  });
});
