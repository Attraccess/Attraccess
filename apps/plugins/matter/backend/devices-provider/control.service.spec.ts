// The actions of a device against the fake sidecar: one command per request, what became of it, and never one sent
// twice.
import type { ConnectionStatus } from '../client/connection';
import { SidecarTimeoutError } from '../client/errors';
import { act } from '../testing/devices.test-utils';
import { createMatterHarness, endpoint, health, node, type MatterHarness } from '../testing/matter-harness.test-utils';

const ON_OFF = 0x0006;
const DOOR_LOCK = 0x0101;
const RUN = 'aB3-x_Y-9zQ';
const ID = '00000000-0000-4000-8000-000000000007';

const plug = () => {
  const part = endpoint(1, [ON_OFF]);
  part.clusters = part.clusters.map((cluster) => ({ ...cluster, acceptedCommandIds: [0, 1, 2] }));
  return part;
};

const PIN_FOR_REMOTE_OPERATION = 0x0033;
const lock = () => {
  const part = endpoint(3, [DOOR_LOCK]);
  part.deviceTypes = [{ deviceTypeId: 0x000a, revision: 3 }];
  part.clusters = [
    {
      clusterId: DOOR_LOCK,
      role: 'server',
      revision: 7,
      // PIN credentials and credentials over the air.
      featureMap: 0b1000_0001,
      attributeIds: [0, 1, 2, PIN_FOR_REMOTE_OPERATION],
      acceptedCommandIds: [0, 1],
    },
  ];
  return part;
};

type Invoke = { body: { requestId: string; commandId: number } };

describe('the actions of a Matter device', () => {
  let h: MatterHarness;
  /** On/Off as the device holds it: the confirmation read answers with it. */
  let on: boolean;

  const answer = (requestId: string, extra: object) => ({
    requestId,
    outcome: 'accepted',
    acceptedAt: new Date().toISOString(),
    reportedAt: null,
    ...extra,
  });
  const invokes = () => h.fake.sent('commands.invoke');

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), plug(), lock()] })];
    on = false;
    h.fake.handlers['commands.invoke'] = (options) => {
      const { body } = options as unknown as Invoke;
      if (body.commandId === 1) on = true;
      return answer(body.requestId, {});
    };
    h.fake.handlers['attributes.read'] = ({ body }) => ({
      fabricId: '4242',
      nodeId: '5',
      endpointId: (body as { endpointId: number }).endpointId,
      observedAt: new Date().toISOString(),
      values: [{ clusterId: ON_OFF, attributeId: 0, value: on }],
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 20, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  it('say what stays after the relay was switched, and nothing about the toggle or the lock', async () => {
    const parts = (await h.provider.describe('5'))?.parts ?? [];
    const actions = parts.flatMap((part) => part.actions);
    expect(actions.map(({ key }) => key)).toEqual(expect.arrayContaining(['onOff.toggle', 'doorLock.unlock']));
    expect(actions.flatMap(({ key, sets }) => (sets ? [[key, sets]] : []))).toEqual([
      ['onOff.on', [{ state: 'onOff.on', value: true }]],
      ['onOff.off', [{ state: 'onOff.on', value: false }]],
    ]);
  });

  it('are confirmed by the device, and logged as the flow run that asked for them', async () => {
    expect(await act(h, '5', '1', 'onOff.on', { executionId: ID })).toEqual({ outcome: 'confirmed' });
    const entries = h.entries().filter(({ action }) => action.includes('command'));
    expect(entries.map(({ details }) => details.outcome)).toEqual(['requested', 'confirmed']);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        principal: { kind: 'system' },
        details: { commandOrigin: 'flow', flowRunId: RUN, flowNodeId: 'node-1' },
      });
      expect(entry.details).not.toHaveProperty('requestedBy');
    }
  });

  it('are logged without a flow when an administrator tries them', async () => {
    await act(h, '5', '1', 'onOff.on', { origin: 'test', correlationId: null, flow: null });
    const requested = h.entries().find(({ details }) => details.outcome === 'requested');
    expect(requested?.details).toMatchObject({ commandOrigin: 'direct' });
    expect(requested?.details).not.toHaveProperty('flowRunId');
  });

  it('are sent once, however often the same execution is asked for', async () => {
    const first = await act(h, '5', '1', 'onOff.on', { executionId: ID });
    expect(await act(h, '5', '1', 'onOff.on', { executionId: ID })).toEqual(first);
    expect(invokes()).toHaveLength(1);
    await act(h, '5', '1', 'onOff.on');
    expect(invokes()).toHaveLength(2);
  });

  it('are rejected when the device says no', async () => {
    h.fake.handlers['commands.invoke'] = (options) =>
      answer((options as unknown as Invoke).body.requestId, {
        outcome: 'failed',
        acceptedAt: null,
        failureCode: 'FAILURE',
      });
    expect(await act(h, '5', '1', 'onOff.on')).toEqual({ outcome: 'rejected', reason: 'FAILURE' });
  });

  it('are unconfirmed, and not sent again, when the device did not answer in time', async () => {
    h.fake.handlers['commands.invoke'] = () => {
      throw new SidecarTimeoutError('late');
    };
    expect(await act(h, '5', '1', 'onOff.on')).toMatchObject({ outcome: 'unconfirmed', reason: expect.any(String) });
    expect(invokes()).toHaveLength(1);
  });

  it('are only sent when nothing on the device shows what they did', async () => {
    h.fake.nodes = [
      node('5', {
        endpoints: [
          endpoint(0, [0x0028]),
          {
            ...endpoint(1, [0x0102]),
            deviceTypes: [{ deviceTypeId: 0x0202, revision: 1 }],
            clusters: [
              {
                clusterId: 0x0102,
                role: 'server',
                revision: 5,
                featureMap: 1,
                attributeIds: [0, 7, 10],
                acceptedCommandIds: [0, 1, 2],
              },
            ],
          },
        ],
      }),
    ];
    const action = (await h.provider.describe('5'))?.parts
      .flatMap(({ actions }) => actions)
      .find(({ key }) => key === 'windowCovering.upOrOpen');
    expect(action).toMatchObject({ confirms: false });
    expect(await act(h, '5', '1', 'windowCovering.upOrOpen')).toEqual({ outcome: 'sent' });
  });

  describe('are not sent', () => {
    afterEach(() => expect(invokes()).toHaveLength(0));

    it.each([
      ['unreachable', 'unreachable', 'device_unreachable'],
      ['stale', 'unreachable', 'device_stale'],
      ['faulted', 'refused', 'device_faulted'],
    ] as const)('to a device that is %s', async (state, outcome, reason) => {
      h.fake.health.set('5', health('5', { state }));
      expect(await act(h, '5', '1', 'onOff.on')).toEqual({ outcome, reason });
    });

    it('when the state of the device cannot be read', async () => {
      h.fake.handlers['nodes.state.get'] = () => {
        throw new SidecarTimeoutError('late');
      };
      const result = await act(h, '5', '1', 'onOff.on');
      expect(result).toEqual({ outcome: 'unreachable', reason: 'sidecar_unavailable' });
    });

    it('when the sidecar does not match the plugin version', async () => {
      const status = h.fake.status.bind(h.fake);
      h.fake.status = () => ({ ...status(), state: 'degraded', reason: 'incompatible' }) as unknown as ConnectionStatus;
      const result = await act(h, '5', '1', 'onOff.on');
      expect(result).toEqual({ outcome: 'refused', reason: 'sidecar_incompatible' });
    });

    it('to a lock that asks for a PIN', async () => {
      h.fake.attributes.set('5', [
        { endpointId: 3, clusterId: DOOR_LOCK, attributeId: PIN_FOR_REMOTE_OPERATION, value: true },
      ]);
      expect(await act(h, '5', '3', 'doorLock.unlock')).toEqual({ outcome: 'refused', reason: 'pin_required' });
    });

    it('when something breaks before', async () => {
      jest.spyOn(h.commands, 'execute').mockRejectedValue(new Error('boom'));
      expect(await act(h, '5', '1', 'onOff.on')).toEqual({ outcome: 'refused', reason: 'unexpected_error' });
    });
  });

  it('guard the commands that unlock a door, and only them', async () => {
    const actions = (await h.provider.describe('5'))?.parts.flatMap((part) => part.actions) ?? [];
    expect(actions.find(({ key }) => key === 'doorLock.unlock')?.guard?.text).toEqual({
      en: expect.stringContaining('unlocks'),
      de: expect.stringContaining('entriegelt'),
    });
    expect(actions.find(({ key }) => key === 'doorLock.lock')?.guard).toBeUndefined();
    expect(actions.find(({ key }) => key === 'onOff.off')?.guard).toBeUndefined();
  });

  it('are unconfirmed when something breaks after they were sent', async () => {
    jest.spyOn(h.commands, 'settled').mockRejectedValue(new Error('boom'));
    expect(await act(h, '5', '1', 'onOff.on')).toMatchObject({ outcome: 'unconfirmed' });
    expect(invokes()).toHaveLength(1);
  });
});
