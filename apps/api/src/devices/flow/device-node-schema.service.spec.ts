import { HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import { COMPANION_PROVIDER, companionDescription } from '../../companion/devices/companion-description';
import { DeviceFlowRig } from '../testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider, plugDescription } from '../testing/fake-device-provider.test-fixture';
import type { DeviceNodeKind } from './device-node-kind';

const device = { provider: 'fake', deviceId: 'plug' };
const main = { ...device, part: 'main' };
type Schema = { properties: Record<string, Record<string, unknown>>; required: string[] };

describe('settings of the device nodes', () => {
  let rig: DeviceFlowRig;
  let fake: FakeDeviceProvider;

  beforeEach(() => {
    const sensor = plugDescription('sensor');
    fake = new FakeDeviceProvider(plugDescription(), {
      ...sensor,
      name: 'Air',
      parts: [{ ...sensor.parts[0], states: sensor.parts[0].states.slice(1, 2), actions: [] }],
    });
    rig = new DeviceFlowRig();
    rig.offer('fake', fake);
  });

  afterEach(() => rig.stop());

  const schema = async (kind: DeviceNodeKind, config: object) =>
    (await rig.schemas.schema(kind, config as Record<string, unknown>)) as unknown as Schema;
  const fieldsOf = async (kind: DeviceNodeKind, config: object) => {
    const { properties } = await schema(kind, config);
    return Object.keys(properties).filter((key) => !properties[key].hidden);
  };
  const choices = (property: Record<string, unknown>) =>
    (property.oneOf as { const: unknown }[]).map((choice) => choice.const);

  it('starts with the devices of every provider, by name', async () => {
    const { properties } = await schema('changed', {});
    expect(properties.deviceId).toMatchObject({
      controlKind: 'device',
      devices: [
        { deviceId: 'sensor', title: 'Air', provider: 'fake', providerName: 'Fake' },
        { deviceId: 'plug', title: 'Laser plug' },
      ],
    });
  });

  it('names the kind of a device whose provider says it', async () => {
    const kind = { en: 'Socket', de: 'Steckdose' };
    fake.devices.set('plug', { ...plugDescription(), kind });
    const { properties } = await schema('changed', {});
    expect(properties.deviceId.devices).toMatchObject([{ title: 'Air' }, { title: 'Laser plug', kind }]);
    expect((properties.deviceId.devices as object[])[0]).not.toHaveProperty('kind');
  });

  describe('the list of devices', () => {
    const titles = async () => {
      const { properties } = await schema('changed', {});
      return (properties.deviceId.devices as { title: string }[]).map(({ title }) => title);
    };

    it('is asked for once while the settings are refreshed, whoever asks', async () => {
      const list = jest.spyOn(fake, 'list');
      await Promise.all([titles(), titles()]);
      await expect(titles()).resolves.toEqual(['Air', 'Laser plug']);
      expect(list).toHaveBeenCalledTimes(1);
      const later = Date.now() + 10_001;
      const now = jest.spyOn(Date, 'now').mockReturnValue(later);
      await titles();
      now.mockRestore();
      expect(list).toHaveBeenCalledTimes(2);
    });

    it('leaves out a replaced device while its replacement is there, except for a node that names it', async () => {
      const other = new FakeDeviceProvider({ ...plugDescription('new'), name: 'New' });
      const registration = rig.offer('other', other);
      fake.devices.set('plug', { ...plugDescription(), replacedBy: { provider: 'other', deviceId: 'new' } });
      await expect(titles()).resolves.toEqual(['Air', 'New']);
      const { devices } = await rig.schemas.choices({ provider: 'fake', deviceId: 'plug' });
      expect(devices.map(({ title }) => title)).toEqual(['Air', 'Laser plug', 'New']);
      registration.unregister();
      await expect(titles()).resolves.toEqual(['Air', 'Laser plug']);
    });

    it('has a new device at once when the provider says so, and devices of another provider stay known', async () => {
      const other = new FakeDeviceProvider({ ...plugDescription('other'), name: 'Other' });
      const registration = rig.offer('other', other);
      const list = jest.spyOn(fake, 'list');
      await expect(titles()).resolves.toEqual(['Air', 'Laser plug', 'Other']);
      other.devices.set('new', { ...plugDescription('new'), name: 'New' });
      registration.changed();
      await expect(titles()).resolves.toEqual(['Air', 'Laser plug', 'New', 'Other']);
      expect(list).toHaveBeenCalledTimes(1);
    });
  });

  it('narrows from the device to the part, the state and its settings', async () => {
    const parts = (await schema('changed', device)).properties;
    expect(parts.part).toMatchObject({ default: 'main' });
    expect(choices(parts.state)).toEqual(['on', 'power', 'energy', 'alarm', 'mode']);
    await expect(fieldsOf('changed', { ...main, state: 'power', startWhen: 'above' })).resolves.toEqual([
      'deviceId',
      'part',
      'state',
      'startWhen',
      'limit',
      'hysteresis',
      'minimumInterval',
      'checkCurrent',
      'label',
    ]);
  });

  it('does not show the only part, and preselects the only state', async () => {
    const { properties } = await schema('changed', { provider: 'fake', deviceId: 'sensor' });
    expect(properties.part).toMatchObject({ hidden: true, default: 'main' });
    expect(properties.state).toMatchObject({ default: 'power' });
    expect(properties.startWhen).toBeDefined();
  });

  it('offers to ask the device only for a state it can be asked for', async () => {
    await expect(fieldsOf('read', { ...main, state: 'power' })).resolves.toContain('readFrom');
    await expect(fieldsOf('read', { ...main, state: 'energy' })).resolves.not.toContain('readFrom');
  });

  it('offers the actions that all chosen parts share, with their arguments', async () => {
    const both = (await schema('control', { ...device, parts: ['main', 'input:0'] })).properties;
    expect(choices(both.action)).toEqual(['on']);
    const { properties, required } = await schema('control', { ...device, parts: ['main'], action: 'dim' });
    expect(properties.arg_level).toMatchObject({
      type: 'number',
      controlKind: 'slider',
      minimum: 0,
      maximum: 100,
      multipleOf: 1,
      default: 0,
      allowsTemplate: true,
    });
    expect(required).toContain('arg_level');
    expect(required).not.toContain('arg_note');
  });

  it('says for the lock of an iPad only that a session waits for it on "Fail flow" alone', async () => {
    const companion = (id: number, platform: string) =>
      companionDescription(
        { id, name: platform, platform, canLock: true },
        { state: 'reachable', reason: null, since: null },
      );
    rig.offer(COMPANION_PROVIDER, new FakeDeviceProvider(companion(1, 'ipados'), companion(2, 'win32')));
    const noticeOf = async (deviceId: string, action: string) =>
      (await schema('control', { provider: COMPANION_PROVIDER, deviceId, parts: ['main'], action })).properties
        .notice_action;
    expect(await noticeOf('1', 'lock')).toMatchObject({
      controlKind: 'notice',
      title: expect.stringContaining('Fail flow'),
    });
    expect(await noticeOf('1', 'unlock')).toBeUndefined();
    expect(await noticeOf('2', 'lock')).toBeUndefined();
  });

  it('takes for several parts only what every part takes', async () => {
    const name = { en: 'X', de: 'X' };
    const option = (value: string) => ({ value, name });
    const part = (key: string, args: readonly object[]) => ({
      ...plugDescription().parts[0],
      key,
      actions: [{ key: 'set', name, timeoutSeconds: 1, confirms: true, arguments: args as never }],
    });
    const several = new FakeDeviceProvider({
      ...plugDescription('both'),
      parts: [
        part('a', [
          { key: 'level', name, type: 'number', min: 0, max: 50 },
          { key: 'time', name, type: 'duration', max: 9 },
          { key: 'speed', name, type: 'choice', options: [option('slow'), option('fast')] },
          { key: 'note', name, type: 'text' },
        ]),
        part('b', [
          { key: 'level', name, type: 'number', min: 10, max: 100 },
          { key: 'time', name, type: 'duration', min: 2 },
          { key: 'speed', name, type: 'choice', options: [option('fast'), option('turbo')] },
          { key: 'note', name, type: 'text' },
        ]),
      ],
    });
    rig.offer('several', several);
    const config = { provider: 'several', deviceId: 'both', parts: ['a', 'b'], action: 'set' };
    const { properties } = await schema('control', config);
    expect(properties.arg_level).toMatchObject({ minimum: 10, maximum: 50 });
    expect(properties.arg_time).toMatchObject({ minimum: 2, maximum: 9 });
    expect(choices(properties.arg_speed)).toEqual(['fast']);
    expect(properties.arg_note).toMatchObject({ type: 'string' });
  });

  it('offers the filters of an event, and missed events only where they can be found', async () => {
    await expect(fieldsOf('event', device)).resolves.toEqual([
      'deviceId',
      'part',
      'event',
      'filter_kind',
      'includeMissed',
      'label',
    ]);
    await expect(fieldsOf('wait', { ...device, waitFor: 'event' })).resolves.not.toContain('includeMissed');
  });

  it.each([
    ['its provider is missing', { provider: 'gone' }, 'is missing'],
    ['its device is gone', { deviceId: 'gone' }, 'no longer exists'],
  ])('keeps every setting and says so when %s', async (_, change, text) => {
    const config = { ...main, state: 'power', startWhen: 'above', limit: 5, ...change };
    const { properties } = await schema('changed', config);
    expect(properties.notice_device).toMatchObject({ controlKind: 'notice', title: expect.stringContaining(text) });
    expect(Object.keys(properties)).toEqual(expect.arrayContaining(Object.keys(config)));
    expect(properties.limit).toEqual({ hidden: true });
  });

  it('offers to ignore a lost MQTT server only for HTTP and MQTT devices', async () => {
    const fields = async (config: object) =>
      Object.keys((await rig.schemas.schema('health', config as Record<string, unknown>)).properties as object);
    expect(await fields({ ...device, startWhen: 'becomes' })).toEqual(
      expect.arrayContaining(['states', 'checkCurrent']),
    );
    expect(await fields({ ...device, startWhen: 'becomes' })).not.toContain('ignoreConnectionLoss');
    for (const [provider, startWhen] of [HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER].flatMap((key) =>
      ['any', 'becomes'].map((when) => [key, when]),
    ))
      expect(await fields({ provider, deviceId: 'x', startWhen })).toContain('ignoreConnectionLoss');
    expect(await fields({ provider: 'custom', deviceId: 'x', startWhen: 'any' })).not.toContain('ignoreConnectionLoss');
    expect(await fields(device)).not.toContain('checkCurrent');
  });

  it('sums the settings up for the canvas', async () => {
    const rows = async (kind: DeviceNodeKind, config: object) =>
      (await rig.schemas.preview(kind, config as Record<string, unknown>)).map(({ translations }) => translations.de);
    await expect(rows('changed', { ...main, state: 'power', startWhen: 'above', limit: 1000.5 })).resolves.toEqual([
      { label: 'Gerät', value: 'Laser plug' },
      { label: 'Teil', value: 'Socket' },
      { label: 'Zustand', value: 'Power' },
      { label: 'Starten bei', value: 'Steigt über 1.000,5 W' },
    ]);
    await expect(rows('wait', { ...main, state: 'on', equals: 'true', timeout: 120 })).resolves.toContainEqual({
      label: 'Bedingung',
      value: 'Ist gleich Ein, höchstens 2 min',
    });
    await expect(rows('read', { ...main, provider: 'gone' })).resolves.toContainEqual({
      label: 'Gerät',
      value: '„gone“ fehlt',
    });
  });

  it.each<[DeviceNodeKind, object, string[]]>([
    ['changed', {}, ['deviceId', 'part', 'state']],
    ['changed', { ...main, state: 'power', startWhen: 'above' }, ['limit']],
    ['changed', { ...main, state: 'power', startWhen: 'becomes' }, ['startWhen']],
    ['changed', { ...main, state: 'power', minimumInterval: -1, label: 'resource' }, ['minimumInterval', 'label']],
    ['changed', { ...main, state: 'power' }, []],
    ['read', { ...main, state: 'gone' }, ['state']],
    ['read', { ...main, state: 'power', readFrom: 'x', failureBehavior: 'x' }, ['readFrom', 'failureBehavior']],
    ['wait', { ...main, state: 'mode', equals: 'none', timeout: 0 }, ['equals', 'timeout']],
    ['wait', { ...main, state: 'mode', equals: 'eco' }, []],
    ['event', { ...device, part: 'input:0', event: 'pressed', filter_kind: 'x' }, ['filter_kind']],
    ['health', { ...device, startWhen: 'becomes', states: [] }, ['states']],
    ['control', { ...device, parts: ['main'], action: 'dim' }, ['arg_level']],
    ['control', { ...device, parts: ['main'], action: 'dim', arg_level: 101 }, ['arg_level']],
    ['control', { ...device, parts: ['main'], action: 'dim', arg_level: '{{x}}' }, []],
    ['control', { ...device, parts: ['main', 'input:0'], action: 'dim', arg_level: 1 }, ['action']],
    // Nobody can say what the device offers: the saved choice stands.
    ['control', { provider: 'gone', deviceId: 'x', parts: ['y'], action: 'z' }, []],
  ])('validates %s with %j', async (kind, config, fields) => {
    const errors = await rig.schemas.validate(kind, config as Record<string, unknown>);
    expect(errors.map(({ field }) => field)).toEqual(fields);
  });
});
