import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';
import type { WatchedDevice } from '../watch/device-watcher';
import type { ShellyDeviceWatchService, WatchListener } from '../watch/watch.service';
import { AFTER_SAVE_MS, MAX_UNFINISHED_RUNS, REFRESH_EVERY_MS, ShellyFlowTriggerService } from './trigger.service';

const DEVICE = { id: 7, name: 'Saw', generation: 2 } as WatchedDevice;
const POWER = { deviceId: 7, component: { kind: 'switch', id: 0 }, value: 'power' };
const OUTPUT = { ...POWER, value: 'output' };
const RUNNING = { ...POWER, startWhen: 'above', limit: 100 };

type Started = { nodeId: string; shelly: Record<string, unknown> };

let nodes: PluginFlowNodeReference[];
let listener: WatchListener;
let started: Started[];
let latest: ReturnType<ShellyDeviceWatchService['latest']>;
let service: ShellyFlowTriggerService;
const watch = jest.fn(async (_ids: ReadonlySet<number>) => undefined);
const warn = jest.fn();
const findNodes = jest.fn(async () => nodes);
/** The host's trigger call: asks about every saved node, then runs the matching flows. */
const runMatching = async (
  _type: string,
  matches: (config: Record<string, unknown>, id: string) => boolean,
  payload: { shelly: Record<string, unknown> },
): Promise<void> => {
  for (const node of nodes) if (matches(node.data, node.id)) started.push({ nodeId: node.id, ...payload });
};
const trigger = jest.fn(runMatching);

const node = (id: string, data: Record<string, unknown>) => ({ id, data }) as PluginFlowNodeReference;
const observed = (fields: object) => ({
  status: { 'switch:0': fields },
  observedAt: '2030-01-01T00:00:00.000Z',
  source: 'subscription' as const,
});
const report = (fields: object) => listener.onStatus(DEVICE, observed(fields));
const power = (...values: unknown[]) => values.forEach((apower) => report({ apower }));
const values = () => started.map(({ shelly }) => [shelly.previousValue, shelly.value]);

async function start(...saved: PluginFlowNodeReference[]) {
  nodes = saved;
  service = new ShellyFlowTriggerService(
    { flows: { trigger }, hostData: { flows: { findNodes } }, logger: { warn } } as unknown as PluginContext,
    {
      listen: (given: WatchListener) => (listener = given),
      latest: () => latest,
      watch,
    } as unknown as ShellyDeviceWatchService,
  );
  service.onApplicationBootstrap();
  await service.refresh();
}

beforeEach(() => {
  jest.clearAllMocks();
  started = [];
  latest = null;
});
afterEach(() => {
  service.onModuleDestroy();
  jest.useRealTimers();
});

describe('Shelly state changed: what starts a flow', () => {
  it('starts once per crossing, with the values before and after', async () => {
    await start(node('a', RUNNING));
    power(10, 150, 160, 100, 101);
    expect(values()).toEqual([
      [10, 150],
      [100, 101],
    ]);
    expect(started[0]).toEqual({
      nodeId: 'a',
      shelly: {
        available: true,
        value: 150,
        previousValue: 10,
        unit: 'W',
        observation: 'live',
        observedAt: '2030-01-01T00:00:00.000Z',
        source: 'subscription',
        reason: null,
        capability: 'power',
        deviceId: 7,
        component: { kind: 'switch', id: 0 },
        deviceName: 'Saw',
      },
    });
  });

  it('starts when the power falls below the limit, and when an output turns on or off', async () => {
    await start(
      node('idle', { ...RUNNING, startWhen: 'below' }),
      node('on', { ...OUTPUT, startWhen: 'becomes', equals: 'true' }),
      node('off', { ...OUTPUT, startWhen: 'becomes', equals: 'false' }),
      node('any', OUTPUT),
    );
    report({ output: false, apower: 500 });
    report({ output: true, apower: 100 });
    report({ output: true, apower: 99 });
    report({ output: false, apower: 5 });
    expect(started.map(({ nodeId }) => nodeId)).toEqual(['on', 'any', 'idle', 'off', 'any']);
  });

  it('starts nothing on a value that stays the same or is missing', async () => {
    await start(node('a', POWER));
    power(5, 5, null, undefined, 'x', 5);
    expect(started).toEqual([]);
  });

  it('takes the first value after a gap as a baseline only', async () => {
    await start(node('a', RUNNING), node('b', POWER));
    power(10);
    listener.onUnavailable(7);
    power(150, 160);
    power(null);
    power(10, 170);
    expect(started.map(({ nodeId, shelly }) => [nodeId, shelly.previousValue, shelly.value])).toEqual([
      ['b', 150, 160],
      ['a', 10, 170],
      ['b', 10, 170],
    ]);
  });

  it('judges a node by its own device, and starts each of two equal nodes once', async () => {
    await start(node('a', RUNNING), node('copy', RUNNING), node('other', { ...RUNNING, deviceId: 8 }));
    power(10, 150);
    expect(started.map(({ nodeId }) => nodeId)).toEqual(['a', 'copy']);
  });

  it('keeps to the hysteresis and the minimum change of the node', async () => {
    await start(node('limit', { ...RUNNING, hysteresis: 10 }), node('any', { ...POWER, minimumChange: 60 }));
    power(50, 101, 95, 102, 90, 103);
    expect(started.map(({ nodeId, shelly }) => [nodeId, shelly.value])).toEqual([
      ['limit', 101],
      ['limit', 103],
    ]);
    power(110);
    expect(started.at(-1)).toMatchObject({ nodeId: 'any', shelly: { previousValue: 50, value: 110 } });
  });

  it('also starts on the first value when the node asks for it, once', async () => {
    await start(node('a', { ...RUNNING, checkCurrent: true }));
    power(150);
    listener.onUnavailable(7);
    power(160);
    expect(values()).toEqual([[null, 150]]);
    expect(started[0].shelly.observation).toBe('current');
  });

  it('does not wait for a flow that takes long, and gives every start its own values', async () => {
    await start(node('a', POWER));
    const payloads: unknown[] = [];
    const endless: typeof trigger = jest.fn((_type, _matches, { shelly }) => {
      payloads.push([shelly.previousValue, shelly.value]);
      return new Promise<void>(() => undefined);
    });
    trigger.mockImplementationOnce(endless).mockImplementationOnce(endless);
    power(1, 2, 3);
    expect(payloads).toEqual([
      [1, 2],
      [2, 3],
    ]);
  });

  it('starts no more flows while too many are unfinished', async () => {
    await start(node('a', POWER));
    const ends: (() => void)[] = [];
    trigger.mockImplementation(() => new Promise<void>((resolve) => ends.push(resolve)));
    const count = (from: number, many: number) => power(...Array.from({ length: many }, (_, i) => from + i));
    count(0, MAX_UNFINISHED_RUNS + 10);
    expect(trigger).toHaveBeenCalledTimes(MAX_UNFINISHED_RUNS);
    expect(warn).toHaveBeenCalledTimes(1);
    for (const end of ends) end();
    await new Promise((resolve) => setImmediate(resolve));
    count(5000, 1);
    expect(trigger).toHaveBeenCalledTimes(MAX_UNFINISHED_RUNS + 1);
    trigger.mockImplementation(runMatching);
  });

  it('logs a flow that cannot be started', async () => {
    await start(node('a', POWER));
    trigger.mockRejectedValueOnce(new Error('no host'));
    power(1, 2);
    await new Promise((resolve) => setImmediate(resolve));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no host'));
  });
});

describe('Shelly state changed: the saved nodes', () => {
  it('watches each named device once, and none of an unfinished node', async () => {
    await start(
      node('a', RUNNING),
      node('b', OUTPUT),
      node('c', { ...POWER, deviceId: 8 }),
      node('d', { ...RUNNING, deviceId: 9, limit: undefined }),
      node('e', { deviceId: 10 }),
    );
    expect(findNodes).toHaveBeenCalledWith({ type: 'plugin.shelly.state-changed' });
    expect(watch).toHaveBeenLastCalledWith(new Set([7, 8]));
    nodes = [];
    await service.refresh();
    expect(watch).toHaveBeenLastCalledWith(new Set());
  });

  it('watches no device for a deleted resource, but for global flows', async () => {
    const other = { ...RUNNING, deviceId: 8 };
    await start(
      { ...node('global', RUNNING), resourceId: null, resourceName: null },
      { ...node('deleted', other), resourceId: 3, resourceName: null },
    );
    expect(watch).toHaveBeenLastCalledWith(new Set([7]));
  });

  it('keeps what a node knows while it is unchanged, and starts over when it is edited', async () => {
    await start(node('a', RUNNING));
    power(10);
    await service.refresh();
    latest = { device: DEVICE, observation: observed({ apower: 10 }) };
    nodes = [node('a', { ...RUNNING, limit: 50 }), node('new', { ...RUNNING, checkCurrent: true })];
    await service.refresh();
    power(60);
    expect(started.map(({ nodeId }) => nodeId)).toEqual(['a']);
    power(120);
    // Known from the status the device already gave, so the first change counts.
    expect(started.map(({ nodeId }) => nodeId)).toEqual(['a', 'new']);
  });

  it('takes a condition that holds already as known when a node is added', async () => {
    await start();
    latest = { device: DEVICE, observation: observed({ apower: 150 }) };
    nodes = [node('new', { ...RUNNING, checkCurrent: true })];
    await service.refresh();
    expect(started).toEqual([]);
  });

  it('never starts the flow of a node that was changed in the meantime', async () => {
    await start(node('a', RUNNING));
    power(10);
    nodes = [node('a', { ...RUNNING, limit: 500 })];
    power(150);
    expect(trigger).toHaveBeenCalled();
    expect(started).toEqual([]);
  });

  it('looks for nodes regularly, and soon after a flow was saved, until it is closed', async () => {
    jest.useFakeTimers();
    await start();
    findNodes.mockClear();
    await jest.advanceTimersByTimeAsync(REFRESH_EVERY_MS);
    expect(findNodes).toHaveBeenCalledTimes(1);
    service.nodesChanging();
    service.nodesChanging();
    await jest.advanceTimersByTimeAsync(AFTER_SAVE_MS);
    expect(findNodes).toHaveBeenCalledTimes(2);
    service.nodesChanging();
    service.onModuleDestroy();
    service.nodesChanging();
    await jest.advanceTimersByTimeAsync(REFRESH_EVERY_MS);
    expect(findNodes).toHaveBeenCalledTimes(2);
  });

  it('keeps the known nodes when they cannot be read', async () => {
    await start(node('a', RUNNING));
    power(10);
    findNodes.mockRejectedValueOnce(new Error('database'));
    await service.refresh();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('database'));
    power(150);
    expect(started).toHaveLength(1);
  });
});
