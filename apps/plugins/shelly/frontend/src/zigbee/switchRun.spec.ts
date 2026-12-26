import { describe, expect, it, vi } from 'vitest';
import type { JoinedDevice, ReplacementReport, ZigbeeApi, ZigbeeState } from './api';
import { backToWifi, leaveZigbee, switchToZigbee } from './switchRun';

const SHELLY = 'A8032ABE5434';
const ADDRESS = '0xa8032afffebe5434';
const OTHER = '0x0000000000000001';
const THIRD = '0x0000000000000002';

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
const joined = (deviceId: string, patch: Partial<JoinedDevice> = {}): JoinedDevice => ({
  deviceId,
  status: 'ready',
  name: deviceId,
  manufacturer: 'Shelly',
  model: 'Mini1',
  ...patch,
});
const part = (key: string, states: [string, unknown][] = [], actions = ['on']) => ({
  key,
  states: states.map(([name, value]) => ({ key: name, reading: { value } })),
  actions: actions.map((name) => ({ key: name })),
});
const report = (waiting = 0): ReplacementReport => ({ flows: [], hidden: { converted: 0, conflicts: 0 }, waiting });
const failure = (status: number, message = `failed with ${status}`) => Object.assign(new Error(message), { status });
const pairing = (devices: JoinedDevice[], open = true) => ({ open, remainingSeconds: open ? 200 : 0, devices });

/** `ip`: the address every Zigbee device reports. */
function fake(devices: JoinedDevice[], ip?: string) {
  const calls: string[] = [];
  let enabled = false;
  const note = <T>(call: string, answer?: T) => vi.fn(async () => (calls.push(call), answer as T));
  const api = {
    state: vi.fn(async () => state({ enabled })),
    enable: vi.fn(async () => {
      enabled = true;
      calls.push('enable');
    }),
    disable: note('disable'),
    steer: note('steer'),
    link: note('link'),
    unlink: note('unlink'),
    startPairing: note('startPairing', { since: 1 }),
    pairing: vi.fn(async () => pairing(devices)),
    stopPairing: note('stopPairing'),
    zigbeeDevice: vi.fn(async (): Promise<{ bridgeId: number }> => Promise.reject(failure(404))),
    device: vi.fn(async (provider: string, _id?: string) => ({
      attention: [] as { key: string }[],
      parts: provider === 'shelly' ? [part('switch:0')] : [part('main', ip ? [['ip_address', ip]] : [])],
    })),
    rename: note('rename'),
    remove: note('remove'),
    forceRemove: note('forceRemove'),
    previewReplacement: note('preview', report()),
    replace: note('replace', report()),
  };
  return { api: api as unknown as ZigbeeApi & typeof api, calls };
}

const run = (api: ZigbeeApi, chosen: () => string | null = () => null, rounds = 10) => {
  let left = rounds;
  const onCandidates = vi.fn();
  const done = switchToZigbee({
    api,
    hardwareId: SHELLY,
    bridgeId: 1,
    onStep: vi.fn(),
    onCandidates,
    onJoined: vi.fn(),
    onRemaining: vi.fn(),
    chosen,
    cancelled: () => left < 0,
    wait: async () => void left--,
  });
  return { done, onCandidates };
};

describe('switching to Zigbee', () => {
  it('links the device with the derived address, converts the flows and closes pairing', async () => {
    const { api, calls } = fake([joined(OTHER), joined(ADDRESS)]);
    await expect(run(api).done).resolves.toMatchObject({ deviceId: ADDRESS, renamed: true, reachable: true });
    expect(calls).toEqual(['startPairing', 'enable', 'steer', 'rename', 'link', 'replace', 'stopPairing']);
    expect(api.link).toHaveBeenCalledWith(SHELLY, { deviceId: ADDRESS, parts: { 'switch:0': 'main' } });
    expect(api.replace).toHaveBeenCalledWith('shelly', SHELLY);
  });

  it('goes on when Zigbee2MQTT refuses the name, and says so', async () => {
    const { api, calls } = fake([joined(ADDRESS)]);
    api.rename.mockRejectedValue(failure(409));
    await expect(run(api).done).resolves.toMatchObject({ renamed: false });
    expect(calls).toEqual(['startPairing', 'enable', 'steer', 'link', 'replace', 'stopPairing']);
  });
});

describe('telling which device is the Shelly', () => {
  it('takes the only Shelly that reports its IP address', async () => {
    const { api } = fake([joined(OTHER)], '192.0.2.7');
    await expect(run(api).done).resolves.toMatchObject({ deviceId: OTHER });
  });

  it.each([
    ['two devices report the address', [joined(OTHER), joined(THIRD)]],
    ['another manufacturer reports the address', [joined(OTHER, { manufacturer: 'Acme' })]],
    ['the manufacturer is not known', [joined(OTHER, { manufacturer: null })]],
  ])('asks when %s', async (_case, devices) => {
    const { api, calls } = fake(devices, '192.0.2.7');
    const { done, onCandidates } = run(api, () => null, 3);
    await expect(done).rejects.toThrow('not_joined');
    expect(onCandidates).toHaveBeenCalledWith(devices);
    expect(calls).not.toContain('link');
  });

  it('links only what was chosen', async () => {
    const { api, calls } = fake([joined(OTHER)]);
    const first = run(api, () => null, 3);
    await expect(first.done).rejects.toThrow('not_joined');
    expect(first.onCandidates).toHaveBeenCalledWith([joined(OTHER)]);
    expect(calls).not.toContain('link');
    expect(calls.slice(-1)).toEqual(['stopPairing']);

    await expect(run(api, () => OTHER).done).resolves.toMatchObject({ deviceId: OTHER });
  });
});

describe('a switch that fails', () => {
  const upTo = {
    pairing: ['startPairing'],
    enabling: ['startPairing', 'enable'],
    joining: ['startPairing', 'enable', 'steer'],
    linking: ['startPairing', 'enable', 'steer', 'rename'],
    converting: ['startPairing', 'enable', 'steer', 'rename', 'link'],
  };

  it('has changed nothing when pairing cannot be opened', async () => {
    const { api, calls } = fake([joined(ADDRESS)]);
    api.startPairing.mockRejectedValue(failure(503));
    await expect(run(api).done).rejects.toThrow('failed with 503');
    expect(calls).toEqual([]);
  });

  it.each([
    ['enable', upTo.pairing],
    ['steer', upTo.enabling],
    ['pairing', upTo.joining],
    ['link', upTo.linking],
    ['replace', upTo.converting],
  ] as const)('at %s stops there and closes pairing', async (step, before) => {
    const { api, calls } = fake([joined(ADDRESS)]);
    api[step].mockRejectedValue(failure(500, step));
    await expect(run(api).done).rejects.toThrow(step);
    expect(calls).toEqual([...before, 'stopPairing']);
  });

  it('closes pairing when the Shelly never comes back from the restart', async () => {
    const { api, calls } = fake([joined(ADDRESS)]);
    api.state.mockResolvedValueOnce(state()).mockResolvedValue(state({ reachable: false, problem: 'unreachable' }));
    await expect(run(api, () => null, 200).done).rejects.toThrow('not_back');
    expect(calls).toEqual([...upTo.enabling, 'stopPairing']);
  });

  it('ends when pairing closed and nobody joined', async () => {
    const { api, calls } = fake([]);
    api.pairing.mockResolvedValue(pairing([], false));
    await expect(run(api, () => null, 200).done).rejects.toThrow('not_joined');
    expect(api.pairing).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([...upTo.joining, 'stopPairing']);
  });

  it('keeps its own reason when closing pairing fails too', async () => {
    const { api } = fake([joined(ADDRESS)]);
    api.link.mockRejectedValue(failure(409, 'already linked'));
    api.stopPairing.mockRejectedValue(failure(503));
    await expect(run(api).done).rejects.toThrow('already linked');
  });

  it('links nothing when it was stopped just as the Shelly was found', async () => {
    const { api, calls } = fake([joined(ADDRESS)]);
    let stopped = false;
    api.device.mockImplementation(async () => {
      stopped = true;
      return { attention: [], parts: [part('main')] };
    });
    const done = switchToZigbee({
      api,
      hardwareId: SHELLY,
      bridgeId: 1,
      onStep: vi.fn(),
      onCandidates: vi.fn(),
      onJoined: vi.fn(),
      onRemaining: vi.fn(),
      chosen: () => null,
      cancelled: () => stopped,
      wait: async () => undefined,
    });
    await expect(done).resolves.toBeNull();
    expect(calls).toEqual([...upTo.joining, 'stopPairing']);
  });
});

// Zigbee2MQTT lists a device as soon as it joins, long before it can do anything.
describe('a Shelly that Zigbee2MQTT has not read yet', () => {
  const unread = async (provider: string) => ({
    attention: [{ key: 'unsupported' }],
    parts: provider === 'shelly' ? [part('switch:0')] : [],
  });

  it('is not linked while its interview runs', async () => {
    const { api, calls } = fake([joined(ADDRESS, { status: 'interviewing' })]);
    await expect(run(api, () => null, 3).done).rejects.toThrow('interview_failed');
    expect(calls).not.toContain('link');
    expect(calls.slice(-1)).toEqual(['stopPairing']);
  });

  it('is linked once the interview succeeded', async () => {
    const { api } = fake([]);
    api.pairing
      .mockResolvedValueOnce(pairing([joined(ADDRESS, { status: 'joined' })]))
      .mockResolvedValue(pairing([joined(ADDRESS)]));
    await expect(run(api).done).resolves.toMatchObject({ deviceId: ADDRESS });
    expect(api.pairing).toHaveBeenCalledTimes(2);
  });

  it('waits for its parts, which may be listed after the interview is reported', async () => {
    const { api } = fake([joined(ADDRESS)]);
    api.device.mockImplementationOnce(unread);
    await expect(run(api).done).resolves.toMatchObject({ deviceId: ADDRESS });
  });

  it('reports a failed interview instead of linking', async () => {
    const { api, calls } = fake([joined(ADDRESS, { status: 'failed' })]);
    await expect(run(api).done).rejects.toThrow('interview_failed');
    expect(calls).not.toContain('link');
    expect(calls.slice(-1)).toEqual(['stopPairing']);
  });
});

describe('a Shelly that joined in an earlier try', () => {
  const earlier = (networkState: string | null = 'joined', bridgeId = 1) => {
    const made = fake([]);
    made.api.zigbeeDevice.mockResolvedValue({ bridgeId });
    made.api.state.mockResolvedValue(state({ enabled: true, networkState }));
    return made;
  };

  it('is linked when it says that it is in the network and Zigbee2MQTT has it', async () => {
    const { api, calls } = earlier();
    await expect(run(api).done).resolves.toMatchObject({ deviceId: ADDRESS });
    expect(api.zigbeeDevice).toHaveBeenCalledWith(ADDRESS);
    // It is on and in the network already.
    expect(calls).toEqual(['startPairing', 'rename', 'link', 'replace', 'stopPairing']);
  });

  it.each([
    ['only an old entry of it is left', 'steering', 1],
    ['another Zigbee2MQTT has it', 'joined', 2],
  ])('is not linked when %s', async (_case, networkState, bridgeId) => {
    const { api, calls } = earlier(networkState, bridgeId);
    await expect(run(api, () => null, 3).done).rejects.toThrow('not_joined');
    expect(calls).not.toContain('link');
  });

  it('is held back until it was read, and refused when that failed', async () => {
    const unread = earlier();
    unread.api.device.mockResolvedValue({ attention: [{ key: 'unsupported' }], parts: [] });
    await expect(run(unread.api, () => null, 2).done).rejects.toThrow('not_joined');

    const failed = earlier();
    failed.api.device.mockResolvedValue({ attention: [{ key: 'interview_failed' }], parts: [] });
    await expect(run(failed.api).done).rejects.toThrow('interview_failed');
    expect(failed.calls).not.toContain('link');
  });
});

describe('going back to Wi-Fi', () => {
  const back = (api: ZigbeeApi) => backToWifi(api, SHELLY, ADDRESS);
  const to = { provider: 'shelly', deviceId: SHELLY };

  it('changes the flows while both devices are known, and removes the device while its radio is on', async () => {
    const { api, calls } = fake([]);
    await expect(back(api)).resolves.toEqual({ report: report(), left: true, stillListed: false });
    expect(calls).toEqual(['preview', 'replace', 'remove', 'disable', 'unlink']);
    expect(api.previewReplacement).toHaveBeenCalledWith('zigbee2mqtt', ADDRESS, to);
    expect(api.replace).toHaveBeenCalledWith('zigbee2mqtt', ADDRESS, to);
    expect(api.remove).toHaveBeenCalledWith('zigbee2mqtt', ADDRESS);
  });

  it('changes nothing while a flow cannot change', async () => {
    const { api, calls } = fake([]);
    api.previewReplacement.mockResolvedValue(report(2));
    await expect(back(api)).resolves.toEqual({ report: report(2), left: false, stillListed: false });
    expect(calls).toEqual([]);
  });

  it('removes nothing when a flow could not change after all', async () => {
    const { api, calls } = fake([]);
    api.replace.mockResolvedValue(report(1));
    await expect(back(api)).resolves.toEqual({ report: report(1), left: false, stillListed: false });
    expect(calls).toEqual(['preview']);
  });

  it.each([
    ['unreachable', 'unreachable'],
    ['password', 'password'],
    [null, 'unreachable'],
  ] as const)('changes no flow when the Shelly does not answer (%s)', async (problem, code) => {
    const { api, calls } = fake([]);
    api.state.mockResolvedValue(state({ reachable: false, problem }));
    await expect(back(api)).rejects.toThrow(code);
    await expect(leaveZigbee(api, SHELLY, ADDRESS)).rejects.toThrow(code);
    expect(calls).toEqual([]);
  });
});

describe('leaving Zigbee without the flows', () => {
  it('counts a device Zigbee2MQTT does not know as gone', async () => {
    const { api, calls } = fake([]);
    api.remove.mockRejectedValue(failure(404));
    await expect(leaveZigbee(api, SHELLY, ADDRESS)).resolves.toEqual({ stillListed: false });
    expect(calls).toEqual(['disable', 'unlink']);
  });

  it('removes the device by force once the radio is off, when asking it to leave failed', async () => {
    const { api, calls } = fake([]);
    api.remove.mockRejectedValue(failure(502));
    await expect(leaveZigbee(api, SHELLY, ADDRESS)).resolves.toEqual({ stillListed: false });
    expect(calls).toEqual(['disable', 'forceRemove', 'unlink']);
    expect(api.forceRemove).toHaveBeenCalledWith(ADDRESS);
  });

  it('says that the device is still listed when that failed too', async () => {
    const { api, calls } = fake([]);
    api.remove.mockRejectedValue(failure(502));
    api.forceRemove.mockRejectedValue(failure(502));
    await expect(leaveZigbee(api, SHELLY, ADDRESS)).resolves.toEqual({ stillListed: true });
    expect(calls).toEqual(['disable', 'unlink']);
  });

  it('keeps the link when Zigbee could not be switched off', async () => {
    const { api, calls } = fake([]);
    api.disable.mockRejectedValue(failure(502));
    await expect(leaveZigbee(api, SHELLY, ADDRESS)).rejects.toThrow('failed with 502');
    expect(calls).toEqual(['remove']);
  });
});
