import { deviceReading, unavailableReading, type DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { plugDescription } from '../testing/fake-device-provider.test-fixture';
import { DeviceModel } from './device-model';

const at = (second: number) => ({ observedAt: `2026-01-01T00:00:0${second}.000Z` });

describe('DeviceModel', () => {
  let model: DeviceModel;

  beforeEach(() => {
    model = new DeviceModel('fake', 'plug');
    model.replace(plugDescription(), [], true);
  });

  const report = (reading: ReturnType<typeof deviceReading>) =>
    model.apply([{ part: 'main', state: 'power', reading }]);
  const learn = (value: number, second: number) =>
    model.learn({ part: 'main', state: 'power', reading: deviceReading(value, at(second)) });
  const reported = () => model.reading('main', 'power');
  const latest = () => model.latest('main', 'power');

  it('keeps what was asked for apart from what was reported, and knows the newer one as the last', () => {
    report(deviceReading(1, at(1)));
    learn(3, 3);
    expect([reported()?.value, latest()?.value]).toEqual([1, 3]);
    // Read before the other one, told after it.
    learn(2, 2);
    report(deviceReading(2, at(2)));
    expect([reported()?.value, latest()?.value]).toEqual([2, 3]);
    report(deviceReading(4, at(4)));
    expect([reported()?.value, latest()?.value]).toEqual([4, 4]);
  });

  it('knows an answer as the last value while nobody follows the state, and only as that once it cannot be read', () => {
    learn(3, 3);
    report(unavailableReading('not_reported'));
    expect(latest()).toMatchObject({ available: true, value: 3, unit: 'W' });
    report(unavailableReading('timeout'));
    expect(latest()).toMatchObject({ available: false, reason: 'timeout', lastKnown: { value: 3 } });
    model.interrupt('disconnected');
    expect(latest()).toMatchObject({ available: false, reason: 'disconnected', lastKnown: { value: 3 } });
    expect(reported()?.lastKnown).toBeNull();
  });

  it('keeps an answer through a new snapshot that has nothing newer, and drops it for a state that is gone', () => {
    learn(3, 3);
    model.replace(
      plugDescription(),
      [{ part: 'main', state: 'power', reading: unavailableReading('not_reported') }],
      true,
    );
    expect(latest()).toMatchObject({ available: true, value: 3 });

    model.replace(plugDescription(), [{ part: 'main', state: 'power', reading: deviceReading(5, at(5)) }], true);
    expect(latest()?.value).toBe(5);

    learn(6, 6);
    const withoutPower = { ...description, parts: [{ ...part, states: [] }] };
    model.replace(withoutPower, [], true);
    model.replace(plugDescription(), [], true);
    expect(latest()).toMatchObject({ available: false, reason: 'not_reported' });
  });

  it('takes over nothing without a value or a time', () => {
    for (const reading of [deviceReading(3), unavailableReading('timeout')]) {
      model.learn({ part: 'main', state: 'power', reading });
    }
    expect(latest()).toMatchObject({ reason: 'not_reported' });
  });

  const description = plugDescription();
  const [part] = description.parts;
  it.each<[string, object]>([
    ['health', { ...description, health: undefined }],
    ['parts', { ...description, parts: undefined }],
    ['id or name', { ...description, name: undefined }],
    ['states', { ...description, parts: [{ ...part, states: undefined }] }],
    ['events', { ...description, parts: [{ ...part, events: [{ key: 'a' }] }] }],
    ['a part without', { ...description, parts: [{ ...part, key: undefined }] }],
  ])('takes over nothing of a description without usable %s', (problem, wrong) => {
    model.replace({ ...description, name: 'Before' }, [], true);
    expect(() => model.replace(wrong as DeviceDescription, [], true)).toThrow(problem);
    expect(model.name).toBe('Before');
  });
});
