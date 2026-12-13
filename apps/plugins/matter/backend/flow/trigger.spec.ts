// The Matter trigger nodes against the fake sidecar: what starts a flow, what never does, and that each real change
// starts it once, whatever else arrives.
import { deviceEventId } from '../devices/change-bus';
import { bridge, CLUSTERS, doorLock, ACTIVE_POWER, meterPlug, streamOf } from '../testing/flow-devices.test-utils';
import {
  createMatterHarness,
  endpoint,
  FABRIC_ID,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import { MATTER_EVENT_NODE_TYPE, MATTER_HEALTH_CHANGED_NODE_TYPE, MATTER_STATE_CHANGED_NODE_TYPE } from './node-types';

type Config = Record<string, unknown>;
const POWER = { nodeId: '12', endpointId: 1, value: 'electricalPower.activePower' };
const ABOVE = { ...POWER, startWhen: 'above', limit: 100 };
const LOCK = { nodeId: '30', endpointId: 1 };

describe('Matter trigger nodes', () => {
  let h: MatterHarness;
  let stream: ReturnType<typeof streamOf>;

  const setPower = (watts: number) =>
    h.fake.attributes.set('12', [
      { endpointId: 1, clusterId: CLUSTERS.power, attributeId: ACTIVE_POWER, value: (watts * 1000) as never },
    ]);
  const save = (type: string, config: Config, id = 'n1') => h.flows.nodes.set(id, { type, config });
  const matterOf = () => h.flows.started.map(({ payload }) => payload.matter);
  const values = () => matterOf().map((matter) => matter.value);
  /** Starts the plugin's flow side and waits until the devices are read. */
  const boot = async () => {
    h.triggers.onModuleInit();
    h.triggers.onApplicationBootstrap();
    await h.triggers.refresh();
    const nodeIds = [...h.flows.nodes.values()].map((node) => node.config.nodeId as string);
    await waitFor(() => nodeIds.every((nodeId) => h.watch.model(nodeId) !== null));
  };
  const start = (run = h) => {
    h = run;
    stream = streamOf(h);
    h.fake.nodes = [meterPlug(), bridge(), doorLock()];
  };

  beforeEach(() => {
    start(createMatterHarness());
    setPower(10);
  });
  afterEach(() => h.close());

  describe('state changed', () => {
    it('starts once when power rises above the limit and once when it falls below another', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE, 'up');
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...ABOVE, startWhen: 'below', limit: 50 }, 'down');
      await boot();
      for (const watts of [20, 150, 160, 170, 100, 60, 40, 30]) await stream.watts(watts);
      expect(h.flows.started.map(({ id, payload }) => [id, payload.matter.value])).toEqual([
        ['up', 150],
        ['down', 40],
      ]);
      expect(matterOf()[0]).toEqual({
        available: true,
        value: 150,
        previousValue: 20,
        observation: 'live',
        unit: 'W',
        capability: 'electricalPower.activePower',
        nodeId: '12',
        endpointId: 1,
        deviceName: 'Plug workshop',
        observedAt: expect.any(String),
        freshness: 'fresh',
        stale: false,
        quality: 'good',
        source: 'subscription',
        reason: null,
        lastKnown: null,
      });
    });

    it('adds up small changes to the minimum change, whatever the device says about its health in between', async () => {
      setPower(100);
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...POWER, startWhen: 'any', minimumChange: 10 });
      await boot();
      for (const watts of [105, 109, 110]) {
        await stream.watts(watts);
        await stream.health('12', 'reachable');
      }
      expect(matterOf()).toMatchObject([{ value: 110, previousValue: 100, observation: 'live' }]);
    });

    it('asks the sidecar for nothing per report', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      const before = h.fake.requests.length;
      for (let watts = 0; watts < 50; watts += 1) await stream.watts(watts);
      expect(h.fake.requests.length).toBe(before);
    });

    it('notices a crossing that a read of the device saw first', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      await stream.watts(150, { source: 'read' });
      await stream.watts(150);
      expect(matterOf()).toMatchObject([{ value: 150, source: 'device_read' }]);
    });

    it('starts nothing on the first value after a start, also when the stream replays older reports', async () => {
      setPower(500);
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      const old = new Date(Date.now() - 60_000).toISOString();
      await boot();
      await stream.watts(5, { observedAt: old });
      await stream.watts(500, { observedAt: old });
      await stream.watts(510);
      expect(values()).toEqual([]);
      await stream.watts(5);
      await stream.watts(200);
      expect(values()).toEqual([200]);
    });

    it('ignores unknown, malformed and faulted values without losing the known side', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...ABOVE, startWhen: 'below', limit: 5 });
      await boot();
      await stream.watts(null);
      await stream.state('12', 1, CLUSTERS.power, ACTIVE_POWER, 'garbage');
      await stream.watts(0, { fault: { code: 'x', message: 'x' } });
      expect(values()).toEqual([]);
      await stream.watts(1);
      expect(values()).toEqual([1]);
    });

    it('takes the value of a renewed subscription as the new baseline', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      await stream.watts(150, { priming: true });
      await stream.watts(160);
      expect(values()).toEqual([]);
    });

    it('starts once on a current value with the opt-in, marked as such', async () => {
      setPower(500);
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...ABOVE, checkCurrent: true });
      await boot();
      expect(matterOf()).toMatchObject([{ value: 500, observation: 'current', previousValue: null }]);
      await stream.watts(510, { priming: true });
      await stream.watts(520);
      expect(values()).toEqual([500]);
      await stream.watts(5);
      await stream.watts(300, { priming: true });
      expect(matterOf().map(({ value, observation }) => [value, observation])).toEqual([
        [500, 'current'],
        [300, 'current'],
      ]);
    });

    it('takes what is known as the baseline of a new, changed or re-enabled node, whatever its opt-in', async () => {
      await boot();
      setPower(500);
      const config = { ...ABOVE, checkCurrent: true };
      save(MATTER_STATE_CHANGED_NODE_TYPE, config);
      await h.triggers.refresh();
      await waitFor(() => h.watch.model('12') !== null);
      // Changed settings.
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...config, limit: 200 });
      await h.triggers.refresh();
      // Switched off and on.
      h.flows.nodes.clear();
      await h.triggers.refresh();
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...config, limit: 200 });
      await h.triggers.refresh();
      await waitFor(() => h.watch.model('12') !== null);
      await stream.watts(510);
      expect(values()).toEqual([]);
      await stream.watts(5);
      await stream.watts(210);
      expect(values()).toEqual([210]);
    });

    it('notices the first crossing after a node was added to a device already watched', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...ABOVE, limit: 900 }, 'other');
      await boot();
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      h.triggers.nodesChanging();
      await stream.watts(150);
      await waitFor(() => h.flows.started.length === 1);
      expect(h.flows.started[0].id).toBe('n1');
    });

    it('reads the device again when the stream lost its place, as a baseline', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      setPower(700);
      h.fake.loseStream();
      await waitFor(() => h.watch.model('12')?.reading(1, POWER.value)?.value === 700);
      await stream.watts(710);
      expect(values()).toEqual([]);
    });

    it('still judges a report that arrived while the device was read again', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      setPower(700);
      let answer: () => void = () => undefined;
      const held = new Promise<void>((resolve) => (answer = resolve));
      h.fake.handlers['fabric.get'] = async () => {
        await held;
        return { state: 'initialized', fabricId: FABRIC_ID, rootCertFingerprint: null };
      };
      h.fake.loseStream();
      await stream.watts(700);
      answer();
      await waitFor(() => h.flows.started.length === 1);
      expect(matterOf()).toMatchObject([{ value: 700, previousValue: 10, observation: 'live' }]);
    });

    it('does not count a value of an unreachable device that comes back as a crossing', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      await stream.health('12', 'unreachable');
      await stream.health('12', 'reachable');
      await stream.watts(150, { priming: true });
      expect(values()).toEqual([]);
    });

    it('does not let a long flow delay other triggers or the ingestion', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      h.flows.run = () => new Promise(() => undefined);
      await boot();
      await stream.watts(150);
      await stream.watts(10);
      await stream.watts(160);
      expect(values()).toEqual([150, 160]);
    });

    it('watches a bridged part on its own', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, {
        nodeId: '20',
        endpointId: 4,
        value: 'reachability.reachable',
        startWhen: 'becomes',
        equals: 'false',
      });
      h.fake.attributes.set('20', [
        { endpointId: 3, clusterId: CLUSTERS.bridged, attributeId: 0x11, value: true as never },
        { endpointId: 4, clusterId: CLUSTERS.bridged, attributeId: 0x11, value: true as never },
      ]);
      await boot();
      await stream.state('20', 3, CLUSTERS.bridged, 0x11, false);
      expect(values()).toEqual([]);
      await stream.state('20', 4, CLUSTERS.bridged, 0x11, false);
      expect(matterOf()).toMatchObject([{ value: false, deviceName: 'Gate', endpointId: 4, source: 'derived' }]);
    });

    it('judges computed values on health changes and device events', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...LOCK, value: 'doorLock.condition', startWhen: 'any' }, 'condition');
      save(
        MATTER_STATE_CHANGED_NODE_TYPE,
        { ...LOCK, value: 'doorLock.lastAlarm', startWhen: 'becomes', equals: 'lockJammed' },
        'alarm',
      );
      await boot();
      await stream.health('30', 'unreachable');
      await stream.health('30', 'reachable');
      await stream.lockEvent(0, { alarmCode: 0 });
      await stream.lockEvent(2, { lockOperationType: 0 });
      await stream.lockEvent(0, { alarmCode: 0 });
      expect(h.flows.started.map(({ id, payload }) => [id, payload.matter.value])).toEqual([
        ['condition', 'offline'],
        ['condition', 'ok'],
        ['condition', 'jammed'],
        ['alarm', 'lockJammed'],
        ['condition', 'ok'],
        ['condition', 'jammed'],
        ['alarm', 'lockJammed'],
      ]);
    });

    it('starts nothing once the part or the value is gone, and never uses another one', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      h.fake.nodes = [{ ...meterPlug(), endpoints: [endpoint(0, [0x28]), endpoint(1, [6]), endpoint(2, [0x90])] }];
      h.bus.inventoryChanged();
      await waitFor(() => h.watch.model('12')?.offered(1, POWER.value) === null);
      await stream.watts(150);
      await stream.state('12', 2, CLUSTERS.power, ACTIVE_POWER, 500_000);
      expect(values()).toEqual([]);
    });

    it('keeps no device that no flow names any more', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      h.flows.nodes.clear();
      await h.triggers.refresh();
      expect(h.watch.model('12')).toBeNull();
    });
  });

  describe('event', () => {
    it('starts for a live event of the chosen kind, with its data in words', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.lockOperation' });
      await boot();
      await stream.lockEvent(0, { alarmCode: 0 });
      const event = await stream.lockEvent(2, {
        lockOperationType: 1,
        operationSource: 3,
        userIndex: 4,
        fabricIndex: null,
        credentials: [{ credentialType: 1, credentialIndex: 2 }],
      });
      expect(matterOf()).toEqual([
        {
          eventId: deviceEventId(event),
          event: 'doorLock.lockOperation',
          nodeId: '30',
          endpointId: 1,
          deviceName: 'Front door',
          observedAt: event.receivedAt,
          observation: 'live',
          data: { operationType: 'unlock', operationSource: 'keypad', userIndex: 4, fabricIndex: null },
        },
      ]);
    });

    it('narrows the event to the chosen one', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.doorStateChange', only: 'forcedOpen' });
      await boot();
      await stream.lockEvent(1, { doorState: 0 });
      await stream.lockEvent(1, { doorState: 3 });
      expect(matterOf().map((matter) => matter.data)).toEqual([{ doorState: 'forcedOpen' }]);
    });

    it('starts once for an event delivered twice', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm', includeMissed: true });
      await boot();
      const event = await stream.lockEvent(0, { alarmCode: 0 });
      await stream.lockEvent(0, { alarmCode: 0 }, { eventNumber: event.eventNumber, priming: true });
      await h.events.ingestEvent({ ...event, source: 'read' } as never, new Date().toISOString(), 1n);
      expect(h.flows.started).toHaveLength(1);
    });

    it('starts for missed events only with the opt-in, and never for one from before the device was watched', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm' }, 'live-only');
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm', includeMissed: true }, 'missed-too');
      await boot();
      // The first subscription primes with what the device still holds: nobody was watching then.
      await stream.lockEvent(0, { alarmCode: 0 }, { eventNumber: '7', priming: true });
      expect(h.flows.started).toEqual([]);
      await stream.lockEvent(0, { alarmCode: 0 }, { eventNumber: '9', priming: true });
      await stream.lockEvent(0, { alarmCode: 1 }, { eventNumber: '8', source: 'read' });
      expect(h.flows.started.map(({ id, payload }) => [id, payload.matter.observation])).toEqual([
        ['missed-too', 'recovered'],
      ]);
    });

    it('takes an event from before this start, replayed by the stream, as missed', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm' });
      await boot();
      await stream.lockEvent(0, { alarmCode: 0 }, { receivedAt: new Date(Date.now() - 60_000).toISOString() });
      expect(h.flows.started).toEqual([]);
    });
  });

  describe('health changed', () => {
    const states = () => matterOf().map((matter) => [matter.previousState, matter.state]);

    it('starts once per change between known states', async () => {
      save(MATTER_HEALTH_CHANGED_NODE_TYPE, { nodeId: '12', startWhen: 'any' });
      await boot();
      await stream.health('12', 'reachable');
      await stream.health('12', 'unreachable', { reason: 'subscription_lost' as never });
      await stream.health('12', 'unreachable');
      await stream.health('12', 'unknown');
      await stream.health('12', 'unknown');
      await stream.health('12', 'unreachable');
      await stream.health('12', 'reachable');
      expect(states()).toEqual([
        ['reachable', 'unreachable'],
        ['unreachable', 'reachable'],
      ]);
      expect(Object.keys(matterOf()[0])).toEqual([
        'nodeId',
        'deviceName',
        'state',
        'previousState',
        'reason',
        'fault',
        'since',
        'lastContactAt',
      ]);
    });

    it('starts only for the chosen states', async () => {
      save(MATTER_HEALTH_CHANGED_NODE_TYPE, { nodeId: '12', startWhen: 'becomes', states: ['stale', 'unreachable'] });
      await boot();
      for (const state of ['stale', 'reachable', 'unreachable', 'faulted'] as const) await stream.health('12', state);
      expect(states()).toEqual([
        ['reachable', 'stale'],
        ['reachable', 'unreachable'],
      ]);
    });

    it('starts nothing for a removal by Attraccess or a lost sidecar', async () => {
      save(MATTER_HEALTH_CHANGED_NODE_TYPE, { nodeId: '12', startWhen: 'any' });
      await boot();
      const release = h.bus.expectDeparture('12');
      await stream.health('12', 'unreachable');
      release();
      h.fake.setState('degraded');
      await stream.settle();
      expect(states()).toEqual([]);
    });
  });
});
