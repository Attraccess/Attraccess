import { deviceReading, unavailableReading, type DeviceProviderRegistration } from '@attraccess/plugins-backend-sdk';
import { DeviceFlowRig, eventually, quiet } from '../testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../testing/fake-device-provider.test-fixture';

const device = { provider: 'fake', deviceId: 'plug' };
const power = { ...device, part: 'main', state: 'power' };

describe('read and wait nodes', () => {
  let fake: FakeDeviceProvider;
  let rig: DeviceFlowRig;
  let registration: DeviceProviderRegistration;

  beforeEach(() => {
    fake = new FakeDeviceProvider();
    rig = new DeviceFlowRig();
    registration = rig.offer('fake', fake);
  });

  afterEach(() => rig.stop());

  it('asks the device unless it should take what is known', async () => {
    fake.set('power', 50);
    fake.readAnswer = async () => deviceReading(70);
    await expect(rig.reads.read(power)).resolves.toMatchObject({ value: 70, unit: 'W' });
    await expect(rig.reads.read({ ...power, readFrom: 'last' })).resolves.toMatchObject({ value: 50 });
  });

  it('takes what is known of a state the device cannot be asked for', async () => {
    fake.set('energy', 12.5);
    fake.readAnswer = async () => Promise.reject(new Error('Asked for a pushed state.'));
    await expect(rig.reads.read({ ...power, state: 'energy' })).resolves.toMatchObject({ value: 12.5, unit: 'kWh' });
  });

  it.each([
    ['a device that says so', async () => unavailableReading('device_unreachable'), 'device_unreachable'],
    ['a provider that fails', async () => Promise.reject(new Error('broken')), 'provider_unavailable'],
  ])('is unavailable with the last known value for %s', async (_, answer, reason) => {
    fake.set('power', 50);
    const release = rig.watch.watch('fake', 'plug');
    fake.readAnswer = answer;
    await expect(rig.reads.read(power)).resolves.toMatchObject({
      available: false,
      value: null,
      unit: 'W',
      reason,
      lastKnown: { value: 50 },
    });
    release();
  });

  it('knows afterwards what the device just answered, unless something newer was reported', async () => {
    const at = (second: number) => ({ observedAt: `2026-01-01T00:00:0${second}.000Z` });
    const release = rig.watch.watch('fake', 'plug');
    fake.setReading('power', deviceReading(150, at(2)));
    fake.readAnswer = async () => deviceReading(77, at(3));
    await rig.reads.read(power);
    await expect(rig.reads.read({ ...power, readFrom: 'last' })).resolves.toMatchObject({ value: 77 });
    fake.readAnswer = async () => deviceReading(60, at(1));
    await rig.reads.read(power);
    await expect(rig.reads.read({ ...power, readFrom: 'last' })).resolves.toMatchObject({ value: 77 });
    release();
  });

  it('takes a value that was only read for no reported one', async () => {
    const release = rig.watch.watch('fake', 'plug');
    fake.readAnswer = async () => deviceReading(3, { observedAt: new Date().toISOString() });
    await rig.reads.read(power);
    expect(rig.watch.model('fake', 'plug')?.reading('main', 'power')).toMatchObject({ reason: 'not_reported' });
    const waiting = rig.waits.wait({ ...power, condition: 'below', limit: 5, timeout: 1 });
    // Not matched by the old value; it is still the last known one.
    await expect(waiting).resolves.toMatchObject({ outcome: 'timeout', value: null, lastKnown: { value: 3 } });
    fake.set('power', 2);
    await expect(rig.waits.wait({ ...power, condition: 'below', limit: 5 })).resolves.toMatchObject({ value: 2 });
    await expect(rig.reads.read({ ...power, readFrom: 'last' })).resolves.toMatchObject({ value: 2 });
    release();
  });

  it('is unavailable while the provider is missing, not failed', async () => {
    await expect(rig.reads.read({ ...power, provider: 'gone' })).resolves.toMatchObject({
      available: false,
      reason: 'provider_missing',
    });
  });

  it.each([
    ['the device', { deviceId: 'gone' }],
    ['the part', { part: 'gone' }],
    ['the state', { state: 'gone' }],
  ])('fails a read and a wait when %s is gone', async (_, gone) => {
    const config = { ...power, ...gone, limit: 1 };
    await expect(rig.reads.read(config)).rejects.toThrow('no longer');
    await expect(rig.waits.wait(config)).rejects.toThrow('no longer');
    expect(fake.observers.size).toBe(0);
  });

  it('takes no value as met before the provider vouches for all of them', async () => {
    const release = rig.watch.watch('fake', 'plug');
    fake.set('power', 200);
    fake.snapshot('plug', true);
    let over = false;
    const waiting = rig.waits.wait({ ...power, limit: 100 }).then((result) => {
      over = true;
      return result;
    });
    await quiet();
    expect(over).toBe(false);
    fake.observers.get('plug')?.settled();
    await expect(waiting).resolves.toMatchObject({ outcome: 'matched', value: 200 });
    release();
  });

  it('waits for an event that passes its filter, not for a missed one', async () => {
    const waiting = rig.waits.wait({
      ...device,
      part: 'input:0',
      waitFor: 'event',
      event: 'pressed',
      filter_kind: 'long',
    });
    fake.event({ id: 'a' });
    fake.event({ id: 'b', data: { kind: 'long' }, missed: true });
    fake.event({ id: 'c', data: { kind: 'long' } });
    await expect(waiting).resolves.toMatchObject({ outcome: 'matched', eventId: 'c', data: { kind: 'long' } });
    await eventually(() => expect(fake.observers.size).toBe(0));
  });

  it('times out with the last known value, and leaves nothing behind', async () => {
    fake.set('power', 50);
    await expect(rig.waits.wait({ ...power, limit: 100, timeout: 1 })).resolves.toMatchObject({
      outcome: 'timeout',
      available: false,
      reason: 'timeout',
      lastKnown: { value: 50 },
    });
    expect([rig.waits.running, fake.observers.size]).toEqual([0, 0]);
  });

  it('ends when Attraccess stops, and when the provider goes away', async () => {
    const [one, two] = [rig.waits.wait({ ...power, limit: 1 }), rig.waits.wait({ ...power, limit: 2 })];
    const failures = [expect(one).rejects.toThrow('missing'), expect(two).rejects.toThrow('missing')];
    registration.unregister();
    await Promise.all(failures);
    rig.offer('fake', fake);
    const three = expect(rig.waits.wait({ ...power, limit: 1 })).rejects.toThrow('stopping');
    rig.waits.onModuleDestroy();
    await three;
  });
});
