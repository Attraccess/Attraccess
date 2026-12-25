import { describe, expect, it, vi } from 'vitest';
import type { JoinedDevice, ZigbeeApi, ZigbeeState } from './api';
import { partsFor } from './parts';
import { backToWifi, switchToZigbee } from './switchRun';

const ADDRESS = '0xa8032afffebe5434';

const state = (patch: Partial<ZigbeeState> = {}): ZigbeeState => ({
  name: 'Kiln relay',
  ipAddress: '192.0.2.7',
  reachable: true,
  problem: null,
  radio: true,
  enabled: false,
  networkState: null,
  address: ADDRESS,
  link: null,
  ...patch,
});
const joined = (deviceId: string): JoinedDevice => ({
  deviceId,
  status: 'ready',
  name: deviceId,
  manufacturer: 'Shelly',
  model: 'Mini1',
});
const part = (key: string, states: [string, unknown][] = [], actions = ['on']) => ({
  key,
  states: states.map(([name, value]) => ({ key: name, reading: { value } })),
  actions: actions.map((name) => ({ key: name })),
});

function fake(devices: JoinedDevice[], ip?: string) {
  const calls: string[] = [];
  let enabled = false;
  const note = (call: string) => async () => void calls.push(call);
  const api = {
    state: async () => state({ enabled }),
    enable: async () => {
      enabled = true;
      calls.push('enable');
    },
    disable: note('disable'),
    steer: note('steer'),
    link: vi.fn(async () => void calls.push('link')),
    unlink: note('unlink'),
    startPairing: async () => ({ since: 1 }),
    pairing: async () => ({ open: true, devices }),
    stopPairing: note('stopPairing'),
    devices: async () => [],
    device: async (provider: string) => ({
      parts: provider === 'shelly' ? [part('switch:0')] : [part('main', ip ? [['ip_address', ip]] : [])],
    }),
    rename: note('rename'),
    remove: note('remove'),
    replace: vi.fn(async () => (calls.push('replace'), { flows: [], hidden: { converted: 0, conflicts: 0 } })),
  };
  return { api: api as unknown as ZigbeeApi & typeof api, calls };
}

const run = (api: ZigbeeApi, chosen: () => string | null = () => null, rounds = 10) => {
  let left = rounds;
  const onCandidates = vi.fn();
  const done = switchToZigbee({
    api,
    hardwareId: 'A8032ABE5434',
    bridgeId: 1,
    onStep: vi.fn(),
    onCandidates,
    chosen,
    cancelled: () => left < 0,
    wait: async () => void left--,
  });
  return { done, onCandidates };
};

describe('partsFor', () => {
  it('maps one output to the main part and several to the endpoints in order', () => {
    expect(partsFor([part('switch:0'), part('input:0', [], [])], [part('main')])).toEqual({ 'switch:0': 'main' });
    expect(partsFor([part('switch:1'), part('switch:0')], [part('l2'), part('l1'), part('main')])).toEqual({
      'switch:0': 'l1',
      'switch:1': 'l2',
    });
  });

  it('maps nothing when the outputs do not correspond', () => {
    expect(partsFor([part('switch:0'), part('switch:1')], [part('main')])).toEqual({});
  });
});

describe('switching to Zigbee', () => {
  it('links the device with the derived address, converts the flows and closes pairing', async () => {
    const { api, calls } = fake([joined('0x0000000000000001'), joined(ADDRESS)]);
    await expect(run(api).done).resolves.toMatchObject({ deviceId: ADDRESS });
    expect(calls).toEqual(['enable', 'steer', 'rename', 'link', 'replace', 'stopPairing']);
    expect(api.link).toHaveBeenCalledWith('A8032ABE5434', { deviceId: ADDRESS, parts: { 'switch:0': 'main' } });
  });

  it('recognises the device by the IP address it reports', async () => {
    const { api } = fake([joined('0x0000000000000001')], '192.0.2.7');
    await expect(run(api).done).resolves.toMatchObject({ deviceId: '0x0000000000000001' });
  });

  it('never links a stranger by itself: it asks, and links only what was chosen', async () => {
    const { api, calls } = fake([joined('0x0000000000000001')]);
    const first = run(api, () => null, 3);
    await expect(first.done).rejects.toThrow('not_joined');
    expect(first.onCandidates).toHaveBeenCalledWith([joined('0x0000000000000001')]);
    expect(calls).not.toContain('link');
    expect(calls.at(-1)).toBe('stopPairing');

    const second = run(api, () => '0x0000000000000001');
    await expect(second.done).resolves.toMatchObject({ deviceId: '0x0000000000000001' });
  });

  it('closes pairing and links nothing when a step fails', async () => {
    const { api, calls } = fake([joined(ADDRESS)]);
    api.enable = async () => Promise.reject(new Error('unreachable'));
    await expect(run(api).done).rejects.toThrow('unreachable');
    expect(calls).toEqual(['stopPairing']);
  });

  it('goes back in an order that changes the flows while both devices are known', async () => {
    const { api, calls } = fake([]);
    await backToWifi(api, 'A8032ABE5434', ADDRESS);
    expect(calls).toEqual(['replace', 'disable', 'remove', 'unlink']);
  });
});
