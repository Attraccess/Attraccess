// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeDevice } from './fakeDevice.test-utils';
import { SHELLY_RPC_DATA, SHELLY_RPC_RX_CONTROL, SHELLY_RPC_TX_CONTROL } from './gatt';
import { connectShellyOverBle, LINK_TIMEOUT_MS, type BluetoothLike } from './webBluetooth';

type Device = Awaited<ReturnType<BluetoothLike['requestDevice']>>;
type Server = Awaited<ReturnType<NonNullable<Device['gatt']>['connect']>>;

const never = <T>() => new Promise<T>(() => undefined);

function server(): Server {
  const { channel } = createFakeDevice();
  const byUuid: Record<string, typeof channel.data> = {
    [SHELLY_RPC_DATA]: channel.data,
    [SHELLY_RPC_TX_CONTROL]: channel.txControl,
    [SHELLY_RPC_RX_CONTROL]: channel.rxControl,
  };
  return { getPrimaryService: async () => ({ getCharacteristic: async (uuid) => byUuid[uuid] }) };
}

/** A chooser that always returns the same device, as browsers do within one page. */
function bluetoothWith(connect: () => Promise<Server>) {
  const disconnect = vi.fn();
  const device: Device = { name: 'Shelly1G4-A0B1C2D3E4F5', gatt: { connect, disconnect } };
  return { bluetooth: { requestDevice: async () => device } satisfies BluetoothLike, disconnect };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('connectShellyOverBle', () => {
  it('gives up on a device that never accepts the connection', async () => {
    const { bluetooth, disconnect } = bluetoothWith(() => never());
    const failed = expect(connectShellyOverBle(bluetooth)).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT_MS);
    await failed;
    expect(disconnect).toHaveBeenCalled();
  });

  it('gives up on a device that connects but never lists its services', async () => {
    const { bluetooth, disconnect } = bluetoothWith(async () => ({ getPrimaryService: () => never() }));
    const failed = expect(connectShellyOverBle(bluetooth)).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT_MS);
    await failed;
    expect(disconnect).toHaveBeenCalled();
  });

  it('drops a link that comes up after giving up', async () => {
    let accept!: (value: Server) => void;
    const { bluetooth, disconnect } = bluetoothWith(() => new Promise((resolve) => (accept = resolve)));
    const failed = expect(connectShellyOverBle(bluetooth)).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT_MS);
    await failed;
    disconnect.mockClear();
    accept(server());
    await vi.advanceTimersByTimeAsync(0);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('keeps the link of a second try when the first one comes up late', async () => {
    const accepts: Array<(value: Server) => void> = [];
    const { bluetooth, disconnect } = bluetoothWith(() => new Promise((resolve) => accepts.push(resolve)));
    const failed = expect(connectShellyOverBle(bluetooth)).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT_MS);
    await failed;
    disconnect.mockClear();

    const second = connectShellyOverBle(bluetooth);
    await vi.advanceTimersByTimeAsync(0);
    accepts.forEach((accept) => accept(server()));
    expect((await second).advertisedName).toBe('Shelly1G4-A0B1C2D3E4F5');
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT_MS);
    expect(disconnect).not.toHaveBeenCalled();
  });
});
