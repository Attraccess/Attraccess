// Triggers and waits when the stream is not a steady one: a start of the plugin, an outage, reports out of order or too
// many of them, a bridge that loses a part.
import { SidecarRequestError } from '../client/errors';
import { ACTIVE_POWER, bridge, CLUSTERS, doorLock, meterPlug, streamOf } from '../testing/flow-devices.test-utils';
import {
  createMatterHarness,
  FABRIC_ID,
  health,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import { MAX_WAITING_ITEMS } from './device-watch.service';
import { MATTER_EVENT_NODE_TYPE, MATTER_HEALTH_CHANGED_NODE_TYPE, MATTER_STATE_CHANGED_NODE_TYPE } from './node-types';
import type { WaitOutput } from './output';
import { MAX_UNFINISHED_RUNS } from './trigger.service';

type Config = Record<string, unknown>;
const POWER = { nodeId: '12', endpointId: 1, value: 'electricalPower.activePower' };
const ABOVE = { ...POWER, startWhen: 'above', limit: 100 };
const LOCK = { nodeId: '30', endpointId: 1 };
const HEALTH = { nodeId: '12', startWhen: 'any' };
const CONTACT = { nodeId: '20', endpointId: 4, value: 'contact.closed' };

describe('devices watched by flows, with gaps', () => {
  let h: MatterHarness;
  let stream: ReturnType<typeof streamOf>;

  const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
  const setPower = (watts: number) =>
    h.fake.attributes.set('12', [
      { endpointId: 1, clusterId: CLUSTERS.power, attributeId: ACTIVE_POWER, value: (watts * 1000) as never },
    ]);
  const setLock = (state: number) =>
    h.fake.attributes.set('30', [{ endpointId: 1, clusterId: CLUSTERS.lock, attributeId: 0, value: state as never }]);
  const setContact = (reachable: boolean, closed: boolean) =>
    h.fake.attributes.set('20', [
      { endpointId: 4, clusterId: CLUSTERS.bridged, attributeId: 0x11, value: reachable as never },
      { endpointId: 4, clusterId: CLUSTERS.contact, attributeId: 0, value: closed as never },
    ]);
  const save = (type: string, config: Config, id = 'n1') => h.flows.nodes.set(id, { type, config });
  const started = () => h.flows.started.map(({ payload }) => payload.matter);
  const values = () => started().map(({ value, observation }) => [value, observation]);
  const states = () => started().map(({ previousState, state }) => [previousState, state]);
  const boot = async () => {
    h.triggers.onModuleInit();
    h.triggers.onApplicationBootstrap();
    await h.triggers.refresh();
    const nodeIds = [...h.flows.nodes.values()].map(({ config }) => config.nodeId as string);
    if (h.fake.state === 'connected') await waitFor(() => nodeIds.every((nodeId) => h.watch.isVerified(nodeId)));
  };
  const waiting = (config: Config) => {
    const state: { result?: WaitOutput } = {};
    void h.waits.wait(config).then((result) => (state.result = result));
    return state;
  };
  /** Holds back the answers about a device until the returned function is called. */
  const holdReads = () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    h.fake.handlers['fabric.get'] = async () => {
      await held;
      return { state: 'initialized', fabricId: FABRIC_ID, rootCertFingerprint: null };
    };
    return () => {
      delete h.fake.handlers['fabric.get'];
      answer();
    };
  };

  beforeEach(() => {
    h = createMatterHarness();
    stream = streamOf(h);
    h.fake.nodes = [meterPlug(), bridge(), doorLock()];
    setPower(10);
  });
  afterEach(() => h.close());

  describe('a start of the plugin', () => {
    it('keeps what the stream replays until the saved nodes are known', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm' }, 'live-only');
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm', includeMissed: true }, 'missed-too');
      h.triggers.onModuleInit();
      await stream.lockEvent(0, { alarmCode: 0 }, { receivedAt: at(-60_000) });
      expect(started()).toEqual([]);
      h.triggers.onApplicationBootstrap();
      await waitFor(() => h.flows.started.length > 0);
      expect(h.flows.started.map(({ id, payload }) => [id, payload.matter.observation])).toEqual([
        ['missed-too', 'recovered'],
      ]);
    });

    it('checks the current value once the sidecar, which was not there yet, connects', async () => {
      setPower(500);
      h.fake.setState('degraded');
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...ABOVE, checkCurrent: true });
      await boot();
      expect(h.watch.model('12')).toBeNull();
      h.fake.setState('connected');
      await waitFor(() => h.flows.started.length === 1);
      await stream.watts(20);
      await stream.watts(200);
      expect(values()).toEqual([
        [500, 'current'],
        [200, 'live'],
      ]);
    });

    it('keeps the known nodes when a later lookup fails', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      const trigger = h.flows.trigger.bind(h.flows);
      h.flows.trigger = async () => {
        throw new Error('no database');
      };
      await h.triggers.refresh();
      h.flows.trigger = trigger;
      await stream.watts(200);
      expect(values()).toEqual([[200, 'live']]);
    });
  });

  describe('an outage', () => {
    it('never lets a wait match a value from before it', async () => {
      setLock(1);
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...LOCK, value: 'doorLock.lockState', startWhen: 'any' });
      await boot();
      h.fake.setState('degraded');
      // Opened by hand while nobody could hear it.
      setLock(2);
      const wait = waiting({ ...LOCK, value: 'doorLock.lockState', equals: 'locked' });
      const answer = holdReads();
      h.fake.setState('connected');
      await stream.settle();
      const second = waiting({ ...LOCK, value: 'doorLock.lockState', equals: 'locked' });
      answer();
      await waitFor(() => h.watch.isVerified('30'));
      expect([wait.result, second.result]).toEqual([undefined, undefined]);
      await stream.state('30', 1, CLUSTERS.lock, 0, 1);
      expect([wait.result?.outcome, second.result?.outcome]).toEqual(['matched', 'matched']);
    });

    it('trusts no value while Matter is paused, and reads again when it runs', async () => {
      setPower(500);
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      h.setStorage('failed');
      const wait = waiting({ ...POWER, condition: 'above', limit: 100 });
      await stream.settle();
      expect(wait.result).toBeUndefined();
      setPower(700);
      h.setStorage('attached');
      await waitFor(() => wait.result !== undefined);
      expect(wait.result).toMatchObject({ outcome: 'matched', value: 700 });
    });

    it('trusts no value of a faulted device before it is heard again', async () => {
      setLock(1);
      h.fake.health.set('30', health('30', { state: 'faulted', lastAliveAt: null }));
      const wait = waiting({ ...LOCK, value: 'doorLock.lockState', equals: 'locked' });
      await waitFor(() => h.watch.isVerified('30'));
      expect(wait.result).toBeUndefined();
      await stream.state('30', 1, CLUSTERS.lock, 0, 1);
      expect(wait.result?.outcome).toBe('matched');
    });

    it('reads again at once when Matter runs while a read that came too early still fails', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      let fail: () => void = () => undefined;
      h.fake.handlers['fabric.get'] = () =>
        new Promise(
          (_resolve, reject) =>
            (fail = () => reject(new SidecarRequestError('Paused.', { code: 'storage_unavailable' }))),
        );
      h.fake.loseStream();
      h.setStorage('attached');
      delete h.fake.handlers['fabric.get'];
      fail();
      await waitFor(() => h.watch.isVerified('12'), 1_000);
    });

    it('keeps what was read over an older report that arrives meanwhile', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...POWER, startWhen: 'any' });
      await boot();
      const answer = holdReads();
      setPower(500);
      h.fake.loseStream();
      await stream.watts(20, { observedAt: at(-1) });
      answer();
      await waitFor(() => h.watch.isVerified('12'));
      expect(h.watch.model('12')?.reading(1, POWER.value)?.value).toBe(500);
      expect(values()).toEqual([]);
    });

    it('lets a wait match what became true meanwhile, as soon as it is read again', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      const wait = waiting({ ...POWER, condition: 'above', limit: 100 });
      h.fake.setState('degraded');
      setPower(150);
      h.fake.setState('connected');
      await waitFor(() => wait.result !== undefined);
      expect(wait.result).toMatchObject({ outcome: 'matched', value: 150 });
      // For the trigger it is a baseline: nobody saw it happen.
      expect(values()).toEqual([]);
    });

    it('matches at once on a device a trigger already watches', async () => {
      setPower(150);
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      const requests = h.fake.requests.length;
      expect(await h.waits.wait({ ...POWER, condition: 'above', limit: 100 })).toMatchObject({ outcome: 'matched' });
      expect(h.fake.requests.length).toBe(requests);
    });

    it('starts once for a health change that is only found when the device is read again', async () => {
      save(MATTER_HEALTH_CHANGED_NODE_TYPE, HEALTH);
      await boot();
      const answer = holdReads();
      h.fake.loseStream();
      await stream.health('12', 'unreachable');
      answer();
      await waitFor(() => h.watch.isVerified('12'));
      await stream.health('12', 'unreachable');
      expect(states()).toEqual([['reachable', 'unreachable']]);
    });

    it('starts nothing for a health that is the same after it, or that nobody knew before', async () => {
      h.fake.health.set('12', health('12', { state: 'unknown' }));
      save(MATTER_HEALTH_CHANGED_NODE_TYPE, HEALTH);
      await boot();
      await stream.health('12', 'reachable');
      h.fake.setState('degraded');
      h.fake.setState('connected');
      await waitFor(() => h.watch.isVerified('12'));
      expect(states()).toEqual([]);
      await stream.health('12', 'unreachable');
      expect(states()).toEqual([['reachable', 'unreachable']]);
    });

    it('does not count a value that becomes valid again as a crossing', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      setPower(500);
      h.fake.health.set('12', health('12', { state: 'stale' }));
      h.fake.loseStream();
      await waitFor(() => h.watch.model('12')?.reading(1, POWER.value)?.lastKnown?.value === 500);
      await stream.health('12', 'reachable');
      await stream.watts(510);
      expect(values()).toEqual([]);
      await stream.watts(10);
      await stream.watts(200);
      expect(values()).toEqual([[200, 'live']]);
    });

    it('takes a fabric that is gone as the device having left', async () => {
      const wait = waiting({ ...POWER, condition: 'above', limit: 100 });
      await waitFor(() => h.watch.isVerified('12'));
      h.fake.nodes = [];
      h.fake.handlers['inventory.get'] = () => {
        throw new SidecarRequestError('No fabric.', { code: 'fabric_absent' });
      };
      h.bus.inventoryChanged();
      await waitFor(() => wait.result !== undefined);
      expect(wait.result?.outcome).toBe('detached');
    });
  });

  describe('reports', () => {
    it('ignores one older than the last it judged', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE, 'power');
      save(MATTER_HEALTH_CHANGED_NODE_TYPE, HEALTH, 'health');
      await boot();
      await stream.watts(150, { observedAt: at(50) });
      await stream.watts(10, { observedAt: at(20) });
      await stream.watts(160, { observedAt: at(90) });
      await stream.health('12', 'unreachable', { changedAt: at(50), stateSince: at(50) });
      await stream.health('12', 'reachable', { changedAt: at(20), stateSince: at(20) });
      // Silence alone moves only the time of the state, not that of the last change.
      await stream.health('12', 'reachable', { changedAt: at(50), stateSince: at(20) });
      expect(h.flows.started.map(({ id }) => id)).toEqual(['power', 'health']);
    });

    it('reads the values again when too many wait, and loses no event', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE, 'power');
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm' }, 'alarm');
      await boot();
      let answer: () => void = () => undefined;
      const held = new Promise<void>((resolve) => (answer = resolve));
      const trigger = h.flows.trigger.bind(h.flows);
      h.flows.trigger = async (...args) => {
        await held;
        return trigger(...args);
      };
      h.triggers.nodesChanging();
      await stream.lockEvent(0, { alarmCode: 0 });
      const report = { fabricId: FABRIC_ID, nodeId: '12', endpointId: 1, clusterId: CLUSTERS.power };
      for (let i = 0; i <= MAX_WAITING_ITEMS; i += 1) {
        h.bus.stateReport({
          ...report,
          attributeId: ACTIVE_POWER,
          value: 20_000,
          observedAt: at(5),
          source: 'subscription_report',
        });
      }
      const reads = h.fake.sent('nodes.state.get').length;
      answer();
      await waitFor(() => h.fake.sent('nodes.state.get').length > reads && h.watch.isVerified('12'));
      await stream.watts(300);
      await waitFor(() => h.flows.started.length === 2);
      expect(h.flows.started.map(({ id }) => id)).toEqual(['alarm', 'power']);
    });

    it('reads the values again when the ingestion dropped some', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      setPower(700);
      h.bus.reportsWereLost();
      await waitFor(() => h.watch.model('12')?.reading(1, POWER.value)?.value === 700);
      expect(values()).toEqual([]);
    });

    it('stops starting a flow whose runs never end, until some do', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...POWER, startWhen: 'any' });
      await boot();
      const ends: (() => void)[] = [];
      h.flows.run = () => new Promise((resolve) => ends.push(resolve));
      for (let i = 0; i < MAX_UNFINISHED_RUNS + 5; i += 1) await stream.watts(1_000 + i);
      expect(h.flows.started).toHaveLength(MAX_UNFINISHED_RUNS);
      ends.forEach((end) => end());
      await stream.settle();
      await stream.watts(5);
      expect(h.flows.started).toHaveLength(MAX_UNFINISHED_RUNS + 1);
    });

    it('takes the last change of a lock whose own clock is behind as seen', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...LOCK, value: 'doorLock.lastChange', startWhen: 'any' });
      await boot();
      await stream.lockEvent(2, { lockOperationType: 1, operationSource: 3 }, { deviceTimestamp: at(-3_600_000) });
      expect(started()).toHaveLength(1);
    });

    it('judges changed settings from the next crossing on', async () => {
      save(MATTER_STATE_CHANGED_NODE_TYPE, ABOVE);
      await boot();
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...ABOVE, limit: 200 });
      await h.triggers.refresh();
      await stream.watts(150);
      await stream.watts(250);
      expect(values()).toEqual([[250, 'live']]);
    });

    it('starts an event node only for its own part and cluster', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm' });
      await boot();
      await stream.lockEvent(0, { alarmCode: 0 }, { endpointId: 2 });
      await stream.lockEvent(0, { alarmCode: 0 }, { clusterId: CLUSTERS.basic });
      expect(started()).toEqual([]);
      await stream.lockEvent(0, { alarmCode: 0 });
      expect(started()).toHaveLength(1);
    });

    it('starts once for an event a recovery read found in the lost range', async () => {
      save(MATTER_EVENT_NODE_TYPE, { ...LOCK, event: 'doorLock.alarm', includeMissed: true });
      await boot();
      const { eventNumber } = await stream.lockEvent(0, { alarmCode: 0 });
      const lost = await stream.lockEvent(0, { alarmCode: 1 }, { nodeId: '31' });
      const read = { ...lost, nodeId: '30', eventNumber: String(Number(eventNumber) + 1), source: 'read' };
      for (let i = 0; i < 2; i += 1) await h.events.ingestEvent(read as never, at(0), BigInt(eventNumber));
      await stream.settle();
      expect(started().map(({ observation }) => observation)).toEqual(['live', 'recovered']);
    });
  });

  describe('a part its bridge cannot reach', () => {
    it('has no current value, whatever the bridge still answers for it', async () => {
      setContact(false, true);
      h.fake.handlers['attributes.read'] = () => ({
        fabricId: FABRIC_ID,
        nodeId: '20',
        endpointId: 4,
        observedAt: at(0),
        values: [{ clusterId: CLUSTERS.contact, attributeId: 0, value: true }],
        errors: [],
      });
      for (const readFrom of ['device', 'last']) {
        expect(await h.stateReads.read({ ...CONTACT, readFrom })).toMatchObject({
          available: false,
          value: null,
          stale: true,
          reason: 'device_unreachable',
          lastKnown: { value: true },
        });
      }
      const wait = waiting({ ...CONTACT, equals: 'true' });
      await waitFor(() => h.watch.isVerified('20'));
      expect(wait.result).toBeUndefined();
      await stream.state('20', 4, CLUSTERS.bridged, 0x11, true);
      expect(wait.result).toMatchObject({ outcome: 'matched', value: true });
    });

    it('starts nothing for its value until it changes again after the bridge reaches it', async () => {
      setContact(true, true);
      save(MATTER_STATE_CHANGED_NODE_TYPE, { ...CONTACT, startWhen: 'becomes', equals: 'false' });
      await boot();
      await stream.state('20', 4, CLUSTERS.bridged, 0x11, false);
      await stream.state('20', 4, CLUSTERS.contact, 0, false);
      await stream.state('20', 4, CLUSTERS.bridged, 0x11, true);
      expect(values()).toEqual([]);
      await stream.state('20', 4, CLUSTERS.contact, 0, true);
      await stream.state('20', 4, CLUSTERS.contact, 0, false);
      expect(values()).toEqual([[false, 'live']]);
    });
  });
});
