import { ResourceFlowNodeType as T, type FlowNodeRecord } from '@attraccess/application-models';
import type { FlowGraphStore, FlowWithCanvas } from '../../flows/flow-graph.port';
import { FakeCompanionDeviceStore } from '../../../companion/fake-companion-device.store';
import { IpadStopLocks } from './ipad-stop-locks';

type Node = { id: string; type: T; data?: object; after?: string; on?: string };

const STOP: Node = { id: 'stop', type: T.INPUT_RESOURCE_USAGE_STOPPED };
const control = (deviceId: number, action = 'lock', provider = 'companion') => ({
  type: T.OUTPUT_DEVICE_CONTROL,
  data: { provider, deviceId: String(deviceId), parts: ['main'], action },
});
const lock = (after: string, deviceId = 1, action?: string, provider?: string): Node => ({
  id: `control-${after}`,
  after,
  ...control(deviceId, action, provider),
});

describe('IpadStopLocks', () => {
  const devices = new FakeCompanionDeviceStore();
  let flows: FlowWithCanvas[];
  /** Flows that are switched off: a link still finds them. */
  let disabled: Set<number>;

  beforeAll(async () => {
    await devices.registerDevice({ name: 'Laser iPad', tokenHash: 'h', platform: 'ipados' });
    await devices.registerDevice({ name: 'Laser PC', tokenHash: 'h', platform: 'win32' });
  });

  beforeEach(() => {
    flows = [];
    disabled = new Set();
  });

  /** A flow that is switched on. */
  const flow = (id: number, resourceId: number | null, ...nodes: Node[]) =>
    flows.push({
      flow: { id, resourceId } as FlowWithCanvas['flow'],
      canvas: {
        nodes: nodes.map(
          ({ id: nodeId, type, data = {} }) => ({ id: nodeId, type, data, flowId: id, resourceId }) as FlowNodeRecord,
        ),
        edges: nodes.flatMap(({ id: target, after, on }) =>
          after ? [{ id: `${after}-${target}`, source: after, target, sourceHandle: on } as never] : [],
        ),
      },
    });

  const enabled = () => flows.filter(({ flow: { id } }) => !disabled.has(id));
  const stopLocks = () =>
    new IpadStopLocks(
      {
        loadEnabledGlobalCanvases: async () => enabled().filter(({ flow: { resourceId: owner } }) => owner === null),
        loadEnabledResourceCanvases: async (id: number) =>
          enabled().filter(({ flow: owned }) => owned.resourceId === id),
        locateNodes: async (targets: Array<{ flowId: number; nodeId: string }>) =>
          targets.flatMap(({ flowId, nodeId }) => {
            const found = flows.find(({ flow: { id } }) => id === flowId);
            return found ? [{ nodeId, flow: found.flow } as never] : [];
          }),
      } as unknown as FlowGraphStore,
      devices,
    );
  const find = (resourceId = 3) => stopLocks().find(resourceId);

  const IPAD = [{ id: 1, name: 'Laser iPad' }];

  it('finds the iPad a stop of the resource locks, however many steps away and on whatever branch', async () => {
    flow(1, 3, STOP, { id: 'if', type: T.PROCESSING_IF, after: 'stop' }, lock('if'));
    expect(await find()).toEqual(IPAD);
    expect(await find(4)).toEqual([]);
  });

  it('finds one in a global flow for every resource', async () => {
    flow(1, null, STOP, lock('stop'));
    expect(await find()).toEqual(IPAD);
    expect(await find(4)).toEqual(IPAD);
  });

  it.each([
    ['a PC', [STOP, lock('stop', 2)]],
    ['an iPad that is only unlocked', [STOP, lock('stop', 1, 'unlock')]],
    ['a device of another provider', [STOP, lock('stop', 1, 'lock', 'http')]],
    ['a flow that runs when a session starts', [{ id: 'start', type: T.INPUT_RESOURCE_USAGE_STARTED }, lock('start')]],
    ['a step nothing leads to', [STOP, { ...lock('stop'), after: undefined }]],
  ])('does not count %s', async (_what, nodes) => {
    flow(1, 3, ...nodes);
    expect(await find()).toEqual([]);
  });

  const receiver: Node = { id: 'in', type: T.LINK_IN, data: { name: 'Stop' } };
  const send = (data: object): Node => ({ id: 'out', type: T.LINK_OUT, after: 'stop', data });

  it('follows a link into another flow, also of another resource', async () => {
    flow(1, null, STOP, send({ targets: [{ flowId: 2, nodeId: 'in' }] }));
    flow(2, 7, receiver, lock('in'));
    expect(await find()).toEqual(IPAD);
  });

  it('follows a link by name into the flows of the stopped resource only', async () => {
    flow(1, null, STOP, send({ mode: 'byName', name: 'Stop' }));
    flow(2, 3, receiver, lock('in'));
    expect(await find(3)).toEqual(IPAD);
    expect(await find(4)).toEqual([]);
  });

  it('does not follow a link into a flow that is switched off, and ends in a loop', async () => {
    flow(
      1,
      3,
      STOP,
      send({
        targets: [
          { flowId: 1, nodeId: 'in' },
          { flowId: 2, nodeId: 'in' },
        ],
      }),
      receiver,
      {
        ...send({ targets: [{ flowId: 1, nodeId: 'in' }] }),
        id: 'back',
        after: 'in',
      },
    );
    flow(2, 3, receiver, lock('in'));
    disabled.add(2);
    expect(await find()).toEqual([]);
  });

  it('does not follow a link into the flow of another resource, which would refuse it', async () => {
    flow(1, 3, STOP, send({ targets: [{ flowId: 2, nodeId: 'in' }] }));
    flow(2, 7, receiver, lock('in'));
    expect(await find()).toEqual([]);
  });

  describe('after a forced end', () => {
    const CHANGE = 'forced-end';
    const lockedAfter = async (...failed: string[]) => {
      devices.sessionChanges.set(CHANGE, new Map());
      const steps = flows.flatMap(({ canvas }) => canvas.nodes).filter(({ id }) => failed.includes(id));
      await stopLocks().lockUnreached(
        3,
        steps.map((node) => ({ node, resourceId: 3 })),
        CHANGE,
      );
      const locks = [...(devices.sessionChanges.get(CHANGE) ?? [])];
      devices.endSessionChange(CHANGE, false);
      return locks;
    };
    const plug = (id: string, after: string): Node => ({ ...lock(after, 1, 'off', 'http'), id });

    it('locks the iPads behind the step that failed', async () => {
      flow(1, 3, STOP, plug('plug', 'stop'), { id: 'if', type: T.PROCESSING_IF, after: 'plug' }, lock('if'));
      expect(await lockedAfter('plug')).toEqual([[1, true]]);
    });

    it('also in a global flow, but not those on a branch that did run', async () => {
      flow(1, null, STOP, plug('plug', 'stop'), plug('fan', 'plug'), lock('stop'));
      expect(await lockedAfter('plug')).toEqual([]);
      expect(await lockedAfter('stop')).toEqual([[1, true]]);
    });

    it('also the iPad whose own step failed, but not one that is only locked when a step fails', async () => {
      flow(1, 3, STOP, plug('plug', 'stop'), { ...lock('plug'), on: 'failure' });
      expect(await lockedAfter('plug')).toEqual([]);
      expect(await lockedAfter('control-plug')).toEqual([[1, true]]);
    });
  });
});
