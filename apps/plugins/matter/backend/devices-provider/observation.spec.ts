// What Attraccess hears about a device while it observes it, against the fake sidecar: which values count as seen
// changing, the door lock events, and the health and notices that come with them.
import { SidecarRequestError } from '../client/errors';
import { deviceEventId } from '../devices/change-bus';
import { ACTIVE_POWER, bridge, CLUSTERS, doorLock, meterPlug, observe, streamOf } from '../testing/devices.test-utils';
import {
  createMatterHarness,
  endpoint,
  health,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';

const POWER = ['1', 'electricalPower.activePower'] as const;

describe('a device as Attraccess observes it', () => {
  let h: MatterHarness;
  let stream: ReturnType<typeof streamOf>;

  const setPower = (watts: number) =>
    h.fake.attributes.set('12', [
      { endpointId: 1, clusterId: CLUSTERS.power, attributeId: ACTIVE_POWER, value: (watts * 1000) as never },
    ]);
  const watch = async (nodeId: string) => {
    const seen = observe(h, nodeId);
    await seen.settled();
    return seen;
  };

  beforeEach(() => {
    h = createMatterHarness();
    stream = streamOf(h);
    h.fake.nodes = [meterPlug(), bridge(), doorLock()];
    setPower(10);
  });
  afterEach(() => h.close());

  describe('values', () => {
    it('starts with the device as a whole, then says each report as it happens', async () => {
      const seen = await watch('12');
      expect(seen.kinds()).toEqual(['snapshot', 'settled']);
      expect(seen.of('snapshot')[0]).toMatchObject({ settling: true, device: { id: '12', name: 'Plug workshop' } });
      await stream.watts(20);
      await stream.watts(150);
      expect(seen.changes(...POWER)).toEqual([
        [10, 'snapshot'],
        [20, 'live'],
        [150, 'live'],
      ]);
      const last = seen
        .of('readings')
        .at(-1)
        ?.readings.find(({ state }) => state === POWER[1]);
      expect(last?.reading).toEqual({
        available: true,
        value: 150,
        unit: 'W',
        observedAt: expect.any(String),
        freshness: 'fresh',
        quality: 'good',
        reason: null,
        lastKnown: null,
      });
    });

    it('asks the sidecar for nothing per report', async () => {
      await watch('12');
      const before = h.fake.requests.length;
      for (let watts = 0; watts < 50; watts += 1) await stream.watts(watts);
      expect(h.fake.requests.length).toBe(before);
    });

    it('does not call the value of a renewed subscription a change seen happening', async () => {
      const seen = await watch('12');
      await stream.watts(150, { priming: true });
      expect(seen.changes(...POWER).at(-1)).toEqual([150, 'found']);
    });

    it('has no value for an unknown, malformed or faulted report', async () => {
      const seen = await watch('12');
      await stream.watts(null);
      await stream.state('12', 1, CLUSTERS.power, ACTIVE_POWER, 'garbage');
      await stream.watts(0, { fault: { code: 'x', message: 'x' } });
      expect(seen.changes(...POWER).slice(1)).toEqual([
        ['null_from_device', 'live'],
        ['malformed', 'live'],
        ['not_reported', 'live'],
      ]);
    });

    it('ignores a report older than the last one', async () => {
      const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
      const seen = await watch('12');
      await stream.watts(5, { observedAt: at(-60_000) });
      await stream.watts(150, { observedAt: at(50) });
      await stream.watts(10, { observedAt: at(20) });
      expect(seen.changes(...POWER).map(([value]) => value)).toEqual([10, 150]);
    });

    it('says nothing any more once released', async () => {
      const seen = await watch('12');
      seen.release();
      const before = seen.said.length;
      await stream.watts(150);
      await stream.health('12', 'unreachable');
      h.fake.loseStream();
      await stream.settle();
      expect(seen.said).toHaveLength(before);
    });

    it('keeps following although one observer throws', async () => {
      const observer = { snapshot: () => undefined, settled: () => undefined, readings: jest.fn(), health: jest.fn() };
      observer.readings.mockImplementationOnce(() => {
        throw new Error('broken');
      });
      h.provider.observe('12', { ...observer, event: jest.fn(), device: jest.fn(), interrupted: jest.fn() });
      const seen = await watch('12');
      await stream.watts(20);
      await stream.watts(30);
      expect(observer.readings).toHaveBeenCalledTimes(2);
      expect(seen.changes(...POWER).at(-1)).toEqual([30, 'live']);
    });
  });

  describe('health', () => {
    it('says the health first, then the values as they count now, which were not seen changing', async () => {
      const seen = await watch('12');
      await stream.health('12', 'unreachable', { reason: 'subscription_lost' as never });
      await stream.health('12', 'reachable');
      expect(seen.of('health').map(({ health: { state, reason } }) => [state, reason])).toEqual([
        ['unreachable', 'subscription_lost'],
        ['reachable', null],
      ]);
      expect(seen.kinds().indexOf('health')).toBeLessThan(seen.kinds().indexOf('readings'));
      expect(seen.changes(...POWER)).toEqual([
        [10, 'snapshot'],
        ['device_unreachable', 'found'],
        [10, 'found'],
      ]);
      expect(seen.changes('1', 'health.state')).toEqual([
        ['reachable', 'snapshot'],
        ['unreachable', 'live'],
        ['reachable', 'live'],
      ]);
    });

    it('trusts no value of a faulted device before it is heard again', async () => {
      const state = { endpointId: 1, clusterId: CLUSTERS.lock, attributeId: 0, value: 1 as never };
      h.fake.attributes.set('30', [state]);
      h.fake.health.set('30', health('30', { state: 'faulted', lastAliveAt: null }));
      const seen = await watch('30');
      await stream.state('30', 1, CLUSTERS.lock, 0, 1);
      expect(seen.changes('1', 'doorLock.lockState')).toEqual([
        ['stale', 'snapshot'],
        ['locked', 'live'],
      ]);
    });

    it('says nothing about a device that Attraccess is removing', async () => {
      const seen = await watch('12');
      const release = h.bus.expectDeparture('12');
      await stream.health('12', 'unreachable');
      await stream.watts(0);
      release();
      expect(seen.kinds()).toEqual(['snapshot', 'settled']);
    });
  });

  describe('the parts of a bridge', () => {
    const contact = ['4', 'contact.closed'] as const;
    beforeEach(() => {
      h.fake.attributes.set('20', [
        { endpointId: 3, clusterId: CLUSTERS.bridged, attributeId: 0x11, value: true as never },
        { endpointId: 4, clusterId: CLUSTERS.bridged, attributeId: 0x11, value: true as never },
        { endpointId: 4, clusterId: CLUSTERS.contact, attributeId: 0, value: true as never },
      ]);
    });

    it('have their own reachability', async () => {
      const seen = await watch('20');
      await stream.state('20', 3, CLUSTERS.bridged, 0x11, false);
      expect(seen.changes('4', 'reachability.reachable')).toEqual([[true, 'snapshot']]);
      await stream.state('20', 4, CLUSTERS.bridged, 0x11, false);
      expect(seen.changes('4', 'reachability.reachable').at(-1)).toEqual([false, 'live']);
    });

    it('have no current values while the bridge cannot reach them, and found ones when it does again', async () => {
      const seen = await watch('20');
      await stream.state('20', 4, CLUSTERS.bridged, 0x11, false);
      await stream.state('20', 4, CLUSTERS.contact, 0, false);
      await stream.state('20', 4, CLUSTERS.bridged, 0x11, true);
      await stream.state('20', 4, CLUSTERS.contact, 0, true);
      expect(seen.changes(...contact)).toEqual([
        [true, 'snapshot'],
        ['device_unreachable', 'found'],
        ['device_unreachable', 'live'],
        [false, 'found'],
        [true, 'live'],
      ]);
    });
  });

  describe('door lock events', () => {
    const LOCK_OPERATION = { lockOperationType: 1, operationSource: 3, userIndex: 4, fabricIndex: null };

    it('gives their data in words and never a credential', async () => {
      const seen = await watch('30');
      const event = await stream.lockEvent(2, {
        ...LOCK_OPERATION,
        credentials: [{ credentialType: 1, credentialIndex: 2 }],
      });
      expect(seen.of('event').map(({ event }) => event)).toEqual([
        {
          part: '1',
          event: 'doorLock.lockOperation',
          id: deviceEventId(event),
          data: { operationType: 'unlock', operationSource: 'keypad', userIndex: 4, fabricIndex: null },
          observedAt: event.receivedAt,
        },
      ]);
    });

    it('gives only events of a lock, once each, on their own part', async () => {
      const seen = await watch('30');
      const event = await stream.lockEvent(0, { alarmCode: 0 });
      await stream.lockEvent(0, { alarmCode: 0 }, { eventNumber: event.eventNumber, priming: true });
      await h.events.ingestEvent({ ...event, source: 'read' } as never, new Date().toISOString(), 1n);
      await stream.lockEvent(0, { alarmCode: 0 }, { clusterId: CLUSTERS.basic });
      await stream.lockEvent(99, {});
      await stream.lockEvent(0, { alarmCode: 0 }, { endpointId: 2 });
      expect(seen.of('event').map(({ event: { part } }) => part)).toEqual(['1', '2']);
    });

    it('marks what was missed, and leaves out what happened before anybody watched', async () => {
      const seen = await watch('30');
      // The first subscription primes with what the device still holds: nobody was watching then.
      await stream.lockEvent(0, { alarmCode: 0 }, { eventNumber: '7', priming: true });
      expect(seen.of('event')).toEqual([]);
      await stream.lockEvent(0, { alarmCode: 0 }, { eventNumber: '9', priming: true });
      await stream.lockEvent(0, { alarmCode: 1 }, { eventNumber: '8', source: 'read' });
      // From before this start, replayed by the stream.
      await stream.lockEvent(1, { doorState: 1 }, { receivedAt: new Date(Date.now() - 60_000).toISOString() });
      expect(seen.of('event').map(({ event: { event, missed } }) => [event, missed])).toEqual([
        ['doorLock.alarm', true],
        ['doorLock.doorStateChange', true],
      ]);
    });

    it('works out the condition of the lock from its events and its health', async () => {
      const seen = await watch('30');
      expect(seen.changes('1', 'doorLock.lastAlarm')).toEqual([['nothing_yet', 'snapshot']]);
      await stream.health('30', 'unreachable');
      await stream.health('30', 'reachable');
      await stream.lockEvent(0, { alarmCode: 0 });
      await stream.lockEvent(2, { lockOperationType: 0 });
      const live = seen.changes('1', 'doorLock.condition').filter(([, how]) => how === 'live');
      expect(live.map(([value]) => value)).toEqual(['offline', 'ok', 'jammed', 'ok']);
      expect(seen.changes('1', 'doorLock.lastAlarm')).toContainEqual(['lockJammed', 'live']);
    });

    it('describes the device again when a notice comes or goes, and not with every report', async () => {
      const seen = await watch('30');
      await stream.lockEvent(0, { alarmCode: 0 });
      await stream.state('30', 1, CLUSTERS.lock, 0, 1);
      await stream.lockEvent(2, { lockOperationType: 0 });
      expect(seen.of('device').map(({ device }) => device?.attention)).toEqual([
        [
          {
            key: '1.doorLock.condition',
            severity: 'danger',
            text: { en: expect.stringContaining('Door lock'), de: expect.stringContaining('Türschloss') },
            link: '/matter/devices/30',
          },
        ],
        [],
      ]);
    });
  });

  describe('its structure', () => {
    it('describes the device again when it was renamed or lost a part', async () => {
      const seen = await watch('12');
      h.fake.nodes = [{ ...meterPlug(), nodeLabel: 'Saw', endpoints: [endpoint(0, [0x28]), endpoint(1, [6])] }];
      h.bus.inventoryChanged();
      await waitFor(() => seen.of('device').length > 0);
      const [{ device }] = seen.of('device');
      expect(device?.name).toBe('Saw');
      expect(device?.parts.flatMap(({ states }) => states.map(({ key }) => key))).not.toContain(POWER[1]);
      await stream.watts(150);
      expect(seen.changes(...POWER)).toHaveLength(1);
    });

    it('says when the device left, and starts over when it comes back', async () => {
      const seen = await watch('12');
      h.fake.nodes = [];
      h.bus.inventoryChanged();
      await waitFor(() => seen.of('device').length > 0);
      expect(seen.of('device')).toEqual([{ kind: 'device', device: null }]);
      h.fake.nodes = [meterPlug()];
      h.bus.inventoryChanged();
      await seen.settled(2);
      expect(seen.of('snapshot')).toHaveLength(2);
    });

    it('takes a fabric that is gone as the device having left', async () => {
      const seen = await watch('12');
      h.fake.nodes = [];
      h.fake.handlers['inventory.get'] = () => {
        throw new SidecarRequestError('No fabric.', { code: 'fabric_absent' });
      };
      h.bus.inventoryChanged();
      await waitFor(() => seen.of('device').length > 0);
      expect(seen.of('device')[0].device).toBeNull();
    });
  });
});
