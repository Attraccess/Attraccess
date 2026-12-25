import { HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER, ResourceFlowNodeType } from '@attraccess/application-models';
import { unavailableReading } from '@attraccess/plugins-backend-sdk';
import { DeviceFlowRig, eventually, InMemoryEvaluationLock, quiet } from '../testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../testing/fake-device-provider.test-fixture';
import { MAX_UNFINISHED_RUNS } from './device-trigger.service';

const device = { provider: 'fake', deviceId: 'plug' };
const power = { ...device, part: 'main', state: 'power' };
const {
  INPUT_DEVICE_STATE_CHANGED: CHANGED,
  INPUT_DEVICE_EVENT: EVENT,
  INPUT_DEVICE_HEALTH_CHANGED: HEALTH,
} = ResourceFlowNodeType;

describe('device trigger nodes', () => {
  let fake: FakeDeviceProvider;
  let rig: DeviceFlowRig;

  beforeEach(() => {
    fake = new FakeDeviceProvider();
    fake.set('power', 50);
    rig = new DeviceFlowRig();
    rig.offer('fake', fake);
  });

  afterEach(() => rig.stop());

  describe('state changed', () => {
    it('puts the result under the label of the node', async () => {
      rig.addNode(CHANGED, { ...power, label: 'meter' });
      const payloads: object[] = [];
      jest.spyOn(rig['triggers']['flows'], 'startFlow').mockImplementation(async (_node, { payload }) => {
        payloads.push(payload);
      });
      await rig.start();
      fake.set('power', 60);
      await quiet();
      expect(payloads).toEqual([
        {
          meter: expect.objectContaining({
            ...power,
            deviceName: 'Laser plug',
            value: 60,
            unit: 'W',
            previousValue: 50,
          }),
        },
      ]);
    });

    it('keeps its memory over unknown values', async () => {
      const any = rig.addNode(CHANGED, power);
      await rig.start();
      fake.setReading('power', unavailableReading('not_reported'));
      fake.set('power', 50);
      fake.set('power', 51);
      await quiet();
      expect(rig.startsOf(any)).toEqual([expect.objectContaining({ value: 51, previousValue: 50 })]);
    });

    it('takes the first value of something that never happened as a change', async () => {
      fake.setReading('alarm', unavailableReading('nothing_yet'));
      const alarm = rig.addNode(CHANGED, { ...power, state: 'alarm' });
      await rig.start();
      fake.set('alarm', 'jammed');
      await quiet();
      expect(rig.startsOf(alarm)).toEqual([expect.objectContaining({ value: 'jammed', previousValue: null })]);
    });

    it('starts nothing when a counter drops, and measures from there', async () => {
      fake.set('energy', 10);
      const counter = rig.addNode(CHANGED, { ...power, state: 'energy', minimumChange: 1 });
      await rig.start();
      for (const value of [0, 0.5, 1]) fake.set('energy', value);
      await quiet();
      expect(rig.startsOf(counter).map(({ value }) => value)).toEqual([1]);
    });

    it('starts at most once per minimum interval', async () => {
      const any = rig.addNode(CHANGED, { ...power, minimumInterval: 1 });
      await rig.start();
      const now = jest.spyOn(Date, 'now');
      const start = 1_000_000;
      for (const [after, value] of [
        [0, 60],
        [500, 70],
        [1_000, 80],
      ]) {
        now.mockReturnValue(start + after);
        fake.set('power', value);
      }
      now.mockRestore();
      await quiet();
      expect(rig.startsOf(any).map(({ value }) => value)).toEqual([60, 80]);
    });

    it('drops a crossing within the minimum interval that is over again', async () => {
      const above = rig.addNode(CHANGED, { ...power, startWhen: 'above', limit: 100, minimumInterval: 0.1 });
      await rig.start();
      for (const value of [120, 90, 130, 80]) fake.set('power', value);
      await quiet(250);
      expect(rig.startsOf(above).map(({ value }) => value)).toEqual([120]);
    });

    it('forgets a crossing within the minimum interval when its node is removed', async () => {
      const above = rig.addNode(CHANGED, { ...power, startWhen: 'above', limit: 100, minimumInterval: 0.1 });
      await rig.start();
      for (const value of [120, 90, 130]) fake.set('power', value);
      rig.nodes.length = 0;
      await rig.save();
      await quiet(250);
      expect(rig.startsOf(above)).toHaveLength(1);
    });

    it.each([
      ['another node of the provider', true],
      ['no other node of the provider', false],
    ])('takes what is known as the baseline of a new node, whatever its opt-in, with %s', async (_, hasOther) => {
      if (hasOther) rig.addNode(CHANGED, power);
      await rig.start();
      fake.set('power', 150);
      await quiet();
      const added = rig.addNode(CHANGED, { ...power, startWhen: 'above', limit: 100, checkCurrent: true });
      await rig.save();
      expect(rig.startsOf(added)).toEqual([]);
      fake.set('power', 90);
      fake.set('power', 110);
      await quiet();
      expect(rig.startsOf(added)).toEqual([expect.objectContaining({ value: 110 })]);
    });

    it('takes what is known as the baseline of a changed node that is the only one', async () => {
      fake.set('power', 150);
      const only = rig.addNode(CHANGED, { ...power, startWhen: 'above', limit: 200, checkCurrent: true });
      await rig.start();
      rig.nodes[0] = { ...rig.nodes[0], data: { ...power, startWhen: 'above', limit: 100, checkCurrent: true } };
      await rig.save();
      expect(rig.startsOf(only)).toEqual([]);
    });

    it('checks the current value with the opt-in once the provider is ready, also of a first node', async () => {
      const late = new FakeDeviceProvider();
      late.set('power', 150);
      const registration = rig.registry.register('late', late);
      await rig.start();
      const config = { ...power, provider: 'late', startWhen: 'above', limit: 100, checkCurrent: true };
      const waiting = rig.addNode(CHANGED, config);
      await rig.save();
      expect(rig.startsOf(waiting)).toEqual([]);
      registration.setReady(true);
      await quiet();
      expect(rig.startsOf(waiting)).toEqual([expect.objectContaining({ value: 150, observation: 'current' })]);
    });

    it('checks the current value at a start with the opt-in', async () => {
      fake.set('power', 150);
      const added = rig.addNode(CHANGED, { ...power, startWhen: 'above', limit: 100, checkCurrent: true });
      await rig.start();
      expect(rig.startsOf(added)).toEqual([expect.objectContaining({ value: 150, observation: 'current' })]);
    });

    it('outlives a value held by the minimum interval that cannot be judged', async () => {
      const above = rig.addNode(CHANGED, { ...power, startWhen: 'above', limit: 100, minimumInterval: 0.1 });
      await rig.start();
      for (const value of [120, 90, 130]) fake.set('power', value);
      const model = jest.spyOn(rig.watch, 'model').mockImplementation(() => {
        throw new Error('broken');
      });
      await quiet(150);
      expect(model).toHaveBeenCalled();
      model.mockRestore();
      expect(rig.startsOf(above)).toHaveLength(1);
    });

    it('does not start a node that was changed or removed meanwhile', async () => {
      const any = rig.addNode(CHANGED, power);
      await rig.start();
      rig.nodes[0] = { ...rig.nodes[0], data: { ...power, minimumChange: 5 } };
      fake.set('power', 60);
      await quiet();
      expect(rig.startsOf(any)).toEqual([]);
    });

    it('stops starting a flow whose runs never end', async () => {
      const any = rig.addNode(CHANGED, power);
      rig.run = () => new Promise(() => undefined);
      await rig.start();
      for (let value = 0; value < MAX_UNFINISHED_RUNS + 5; value += 1) fake.set('power', 1_000 + value);
      await eventually(() => expect(rig.startsOf(any)).toHaveLength(MAX_UNFINISHED_RUNS));
      await quiet();
      expect(rig.startsOf(any)).toHaveLength(MAX_UNFINISHED_RUNS);
    });

    it('gives back every lease of a provider that answers while it is being observed', async () => {
      // The value is only pushed, so what a wait needs is known once the device was described.
      const wait = rig.addNode(ResourceFlowNodeType.PROCESSING_DEVICE_WAIT, { ...power, state: 'energy' });
      await rig.start();
      expect(fake.focus.get('plug')).toEqual([{ part: 'main', state: 'energy' }]);
      rig.nodes.splice(
        rig.nodes.findIndex(({ id }) => id === wait),
        1,
      );
      await rig.save();
      expect(fake.observers.size).toBe(0);
    });

    it('watches no device that no flow names any more', async () => {
      rig.addNode(CHANGED, power);
      await rig.start();
      expect(fake.observers.size).toBe(1);
      expect(fake.focus.get('plug')).toEqual([{ part: 'main', state: 'power' }]);
      rig.nodes.length = 0;
      await rig.save();
      expect(fake.observers.size).toBe(0);
    });
  });

  describe('event', () => {
    const pressed = { ...device, part: 'input:0', event: 'pressed' };

    it('starts for the chosen event, narrowed by its filter', async () => {
      const [all, long] = [rig.addNode(EVENT, pressed), rig.addNode(EVENT, { ...pressed, filter_kind: 'long' })];
      await rig.start();
      fake.event({ id: 'a' });
      fake.event({ id: 'b', data: { kind: 'long' } });
      fake.event({ part: 'main' });
      await quiet();
      expect(rig.startsOf(all).map(({ eventId }) => eventId)).toEqual(['a', 'b']);
      expect(rig.startsOf(long)).toEqual([
        expect.objectContaining({ event: 'pressed', data: { kind: 'long' }, observation: 'live', part: 'input:0' }),
      ]);
    });

    it('starts once for an event delivered twice, and every time for events without an ID', async () => {
      const all = rig.addNode(EVENT, pressed);
      await rig.start();
      for (const id of ['a', 'a', undefined, undefined]) fake.event({ id });
      await quiet();
      expect(rig.startsOf(all)).toHaveLength(3);
    });

    it('starts for missed events only with the opt-in', async () => {
      const [plain, optedIn] = [rig.addNode(EVENT, pressed), rig.addNode(EVENT, { ...pressed, includeMissed: true })];
      await rig.start();
      fake.event({ id: 'a', missed: true });
      await quiet();
      expect(rig.startsOf(plain)).toEqual([]);
      expect(rig.startsOf(optedIn)).toEqual([expect.objectContaining({ observation: 'recovered' })]);
    });
  });

  describe('health changed', () => {
    it('starts once per change between known states, or only for the chosen ones', async () => {
      const [any, back] = [
        rig.addNode(HEALTH, device),
        rig.addNode(HEALTH, { ...device, startWhen: 'becomes', states: ['reachable'] }),
      ];
      await rig.start();
      fake.health('unreachable', 'no_answer');
      fake.health('unknown');
      fake.health('unreachable');
      fake.health('reachable');
      await quiet();
      expect(rig.startsOf(any)).toEqual([
        expect.objectContaining({
          health: 'unreachable',
          previousHealth: 'reachable',
          reason: 'no_answer',
          part: null,
        }),
        expect.objectContaining({ health: 'reachable', previousHealth: 'unreachable' }),
      ]);
      expect(rig.startsOf(back)).toHaveLength(1);
    });

    it('checks the health found at a start with the opt-in, also of a device that cannot be reached', async () => {
      fake.health('unreachable', 'device_offline');
      const wanted = { ...device, startWhen: 'becomes', states: ['unreachable'] };
      const [plain, optedIn, other, any] = [
        rig.addNode(HEALTH, wanted),
        rig.addNode(HEALTH, { ...wanted, checkCurrent: true }),
        rig.addNode(HEALTH, { ...wanted, states: ['reachable'], checkCurrent: true }),
        rig.addNode(HEALTH, { ...device, checkCurrent: true }),
      ];
      await rig.start();
      const late = rig.addNode(HEALTH, { ...wanted, checkCurrent: true });
      await rig.save();
      await quiet();
      expect(rig.startsOf(optedIn)).toEqual([
        expect.objectContaining({ health: 'unreachable', previousHealth: null, reason: 'device_offline' }),
      ]);
      for (const id of [plain, other, any, late]) expect(rig.startsOf(id)).toEqual([]);
    });

    it('checks the first health of the device a saved node moved to, also when it is known only later', async () => {
      const other = new FakeDeviceProvider();
      other.health('unknown');
      rig.offer('other', other);
      const back = { ...device, startWhen: 'becomes', states: ['reachable'] };
      const [plain, optedIn] = [rig.addNode(HEALTH, back), rig.addNode(HEALTH, { ...back, checkCurrent: true })];
      await rig.start();
      expect(rig.startsOf(optedIn)).toHaveLength(1);
      for (const node of rig.nodes) node.data = { ...node.data, provider: 'other' };
      await rig.save();
      expect(rig.startsOf(optedIn)).toHaveLength(1);
      other.health('reachable');
      await quiet();
      expect(rig.startsOf(optedIn)).toHaveLength(2);
      expect(rig.startsOf(plain)).toEqual([]);
    });

    it.each([HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER])(
      'takes a lost connection to the MQTT server for no change with the opt-in of a device of the provider %s',
      async (provider) => {
        const self = { ...device, provider };
        const custom = new FakeDeviceProvider();
        rig.offer(provider, custom);
        const [plain, optedIn, other] = [
          rig.addNode(HEALTH, self),
          rig.addNode(HEALTH, { ...self, ignoreConnectionLoss: true }),
          // Has no such setting, though it can give the same reason.
          rig.addNode(HEALTH, { ...device, ignoreConnectionLoss: true }),
        ];
        await rig.start();
        fake.health('unreachable', 'broker_disconnected');
        custom.health('unreachable', 'broker_disconnected');
        custom.health('unknown');
        custom.health('reachable');
        await quiet();
        expect(rig.startsOf(plain)).toHaveLength(2);
        expect(rig.startsOf(other)).toHaveLength(1);
        expect(rig.startsOf(optedIn)).toEqual([]);
        custom.health('unreachable', 'broker_disconnected');
        custom.health('unknown');
        custom.health('unreachable', 'device_offline');
        await quiet();
        expect(rig.startsOf(optedIn)).toEqual([
          expect.objectContaining({ health: 'unreachable', previousHealth: 'reachable' }),
        ]);
      },
    );

    it('does not take the health from before the provider went away for the one found at its return', async () => {
      const back = { ...device, startWhen: 'becomes', states: ['reachable'], checkCurrent: true };
      const [any, optedIn] = [rig.addNode(HEALTH, device), rig.addNode(HEALTH, back)];
      const registration = rig.registry.register('late', fake);
      for (const entry of rig.nodes) entry.data = { ...entry.data, provider: 'late' };
      registration.setReady(true);
      await rig.start();
      expect(rig.startsOf(optedIn)).toHaveLength(1);
      // An open page keeps what is known about the device.
      const release = rig.watch.watch('late', 'plug');
      registration.unregister();
      fake.disconnect();
      fake.health('unreachable');
      rig.offer('late', fake);
      await quiet();
      fake.reconnect();
      await quiet();
      expect(rig.startsOf(any)).toEqual([]);
      expect(rig.startsOf(optedIn)).toHaveLength(1);
      release();
    });

    it('lets the provider know that somebody looks at the health, and only then', async () => {
      rig.addNode(ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE, power);
      rig.addNode(ResourceFlowNodeType.PROCESSING_DEVICE_WAIT, power);
      rig.addNode(CHANGED, power);
      await rig.start();
      expect(fake.healthFocus.size).toBe(0);
      const added = rig.addNode(HEALTH, device);
      await rig.save();
      expect([...fake.healthFocus]).toEqual(['plug']);
      expect(fake.focus.get('plug')).toEqual([{ part: 'main', state: 'power' }]);
      rig.nodes.splice(
        rig.nodes.findIndex(({ id }) => id === added),
        1,
      );
      await rig.save();
      expect(fake.healthFocus.size).toBe(0);
    });

    it('notices a health that changed while the provider was away', async () => {
      const any = rig.addNode(HEALTH, device);
      await rig.start();
      fake.disconnect();
      fake.health('faulted');
      fake.reconnect();
      await quiet();
      expect(rig.startsOf(any)).toEqual([expect.objectContaining({ health: 'faulted' })]);
    });
  });

  describe('providers that come and go', () => {
    it('stays silent without the provider and starts over when it is back', async () => {
      const any = rig.addNode(CHANGED, power);
      const registration = rig.registry.register('late', new FakeDeviceProvider());
      registration.unregister();
      rig.nodes[0] = { ...rig.nodes[0], data: { ...power, provider: 'late' } };
      await rig.start();
      const late = new FakeDeviceProvider();
      late.set('power', 1);
      const again = rig.offer('late', late);
      await quiet();
      late.set('power', 2);
      await quiet();
      expect(rig.startsOf(any).map(({ value }) => value)).toEqual([2]);
      again.unregister();
      late.set('power', 3);
      await quiet();
      expect(rig.startsOf(any)).toHaveLength(1);
    });
  });

  describe('with several instances of Attraccess', () => {
    it('starts a flow once, and the other instance takes over with a baseline', async () => {
      const lock = new InMemoryEvaluationLock();
      const [first, second] = [new DeviceFlowRig(lock), new DeviceFlowRig(lock)];
      // Both hear the same devices, each with a connection of its own.
      const [a, b] = [new FakeDeviceProvider(), new FakeDeviceProvider()];
      const set = (value: number) => [a, b].forEach((source) => source.set('power', value));
      set(10);
      for (const [instance, source] of [
        [first, a],
        [second, b],
      ] as const) {
        instance.addNode(CHANGED, power, 'node');
        instance.offer('fake', source);
        await instance.start();
      }
      const counts = () => [first.started.length, second.started.length];
      set(20);
      await quiet();
      expect(counts()).toEqual([1, 0]);
      lock.lose('fake');
      second.evaluator.want(new Set(['fake']));
      await quiet();
      set(30);
      await quiet();
      expect(counts()).toEqual([1, 1]);
      expect(second.started[0].result).toMatchObject({ value: 30, previousValue: 20 });
      await Promise.all([first.stop(), second.stop()]);
    });

    it('checks the current value with the opt-in after taking over, and after getting the lock back', async () => {
      const lock = new InMemoryEvaluationLock();
      const other = await lock.tryAcquire('fake', () => undefined);
      const second = new DeviceFlowRig(lock);
      second.offer('fake', fake);
      await second.start();
      const above = second.addNode(CHANGED, { ...power, startWhen: 'above', limit: 100, checkCurrent: true });
      fake.set('power', 150);
      await second.save();
      expect(second.started).toEqual([]);
      const compete = async () => {
        second.evaluator.want(new Set(['fake']));
        await quiet();
      };
      await other?.release();
      await compete();
      expect(second.startsOf(above)).toHaveLength(1);
      lock.lose('fake');
      await compete();
      expect(second.startsOf(above)).toHaveLength(2);
      await second.stop();
    });

    it('keeps the lock when a listener fails', async () => {
      rig.evaluator.onChange(() => {
        throw new Error('broken');
      });
      const any = rig.addNode(CHANGED, power);
      await rig.start();
      expect(rig.evaluator.holds('fake')).toBe(true);
      fake.set('power', 60);
      await quiet();
      expect(rig.startsOf(any)).toHaveLength(1);
      rig.nodes.length = 0;
      await rig.save();
      expect(rig.evaluator.holds('fake')).toBe(false);
    });
  });
});
