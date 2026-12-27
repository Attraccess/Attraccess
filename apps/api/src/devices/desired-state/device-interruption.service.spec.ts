import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { NotFoundException } from '@nestjs/common';
import { DeviceLookupService } from '../directory/device-lookup.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { InMemoryDesiredStateStore } from '../testing/desired-state-store.test-fixture';
import { FakeDeviceProvider, plugDescription } from '../testing/fake-device-provider.test-fixture';
import type { NewDesiredState } from './desired-state-store.port';
import { SaveDeviceInterruptionDto } from './device-interruption.dto';
import { DeviceInterruptionService } from './device-interruption.service';

const plug = { provider: 'fake', deviceId: 'plug' };
const actor = { id: 9, authenticationMethod: 'session' } as never;

/** The plug, whose first action says what it sets. */
function switchable(): DeviceDescription {
  const base = plugDescription();
  const [socket, ...rest] = base.parts;
  const [on, ...others] = socket.actions;
  return {
    ...base,
    parts: [{ ...socket, actions: [{ ...on, sets: [{ state: 'on', value: true }] }, ...others] }, ...rest],
  };
}

describe('the setting of a device for the time after an interruption', () => {
  let store: InMemoryDesiredStateStore;
  let audit: { record: jest.Mock };
  let provider: FakeDeviceProvider;
  let service: DeviceInterruptionService;
  const setUp = (description: DeviceDescription) => {
    const registry = new DeviceProviderRegistry();
    provider = new FakeDeviceProvider(description);
    registry.register('fake', provider).setReady(true);
    service = new DeviceInterruptionService(store, new DeviceLookupService(registry), audit);
  };
  const remember = (more: Partial<NewDesiredState> = {}) =>
    store.add({
      ...plug,
      part: 'main',
      action: 'on',
      arguments: {},
      effects: [{ state: 'on', value: true }],
      onlyOff: false,
      refused: false,
      delivered: true,
      attemptId: null,
      resourceId: null,
      ...more,
    });

  beforeEach(() => {
    store = new InMemoryDesiredStateStore();
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    setUp(switchable());
  });

  it('is "restore" for a device nobody chose anything for, with nothing remembered', async () => {
    expect(await service.get(plug)).toEqual({ isRestorable: true, mode: 'restore', states: [], lastRestore: null });
  });

  it('takes over the choice for a device it replaces, unless somebody chose for it already', async () => {
    const old = { provider: 'fake', deviceId: 'old' };
    await service.takeOver(old, plug, actor);
    expect(store.interruptions.size).toBe(0);
    await store.saveMode(old, 'off');
    await service.takeOver(old, plug, actor);
    expect((await service.get(plug)).mode).toBe('off');
    expect(audit.record).toHaveBeenCalledTimes(1);
    await store.saveMode(old, 'none');
    await service.takeOver(old, plug, actor);
    expect((await service.get(plug)).mode).toBe('off');
  });

  it('has nothing to choose for a device whose actions do not say what they set', async () => {
    setUp(plugDescription());
    expect(await service.get(plug)).toMatchObject({ isRestorable: false, states: [] });
  });

  it('shows what is remembered and what was sent last', async () => {
    await remember();
    await remember({ effects: [{ state: 'on', value: false }], refused: true, attemptId: null });
    const last = { at: '2026-01-01T00:00:00.000Z', results: [{ part: 'main', action: 'on', outcome: 'confirmed' }] };
    await store.saveLastRestore(plug, last);
    expect(await service.get(plug)).toMatchObject({
      states: [{ part: 'main', state: 'on', type: 'boolean', value: true, unit: null }],
      lastRestore: { at: last.at, results: [{ ...last.results[0], partName: { en: expect.any(String) } }] },
    });
  });

  it('names a state the device does not report by its action, and everything by its key while the device is away', async () => {
    await remember({ effects: [{ state: 'color', value: '#ff0000' }] });
    const [part] = switchable().parts;
    const described = switchable();
    setUp({
      ...described,
      parts: [{ ...part, actions: [{ ...part.actions[0], sets: [{ state: 'color', value: '#ff0000' }] }] }],
    });
    expect((await service.get(plug)).states).toMatchObject([
      { partName: part.name, name: part.actions[0].name, type: null, options: [], value: '#ff0000' },
    ]);
    provider.disconnect();
    provider.devices.clear();
    expect(await service.get(plug)).toMatchObject({
      isRestorable: true,
      states: [{ partName: { en: 'main' }, name: { en: 'on' }, type: null, value: '#ff0000' }],
    });
  });

  it('is saved with who chose it, and only when it changed', async () => {
    expect(await service.save(plug, 'off', actor)).toMatchObject({ mode: 'off' });
    await service.save(plug, 'off', actor);
    expect(audit.record.mock.calls).toEqual([
      [
        expect.objectContaining({
          action: 'device.interruption_updated',
          actor,
          details: expect.objectContaining({
            provider: 'fake',
            deviceId: 'plug',
            afterInterruption: 'off',
            previousAfterInterruption: 'restore',
          }),
        }),
      ],
    ]);
    expect(provider.executed).toEqual([]);
  });

  it.each([
    ['device', { ...plug, deviceId: 'gone' }],
    ['provider', { ...plug, provider: 'nobody' }],
  ])('is neither shown nor saved for a %s that does not exist', async (_, device) => {
    await expect(service.get(device)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.save(device, 'off', actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(await store.interruption(device)).toEqual({ mode: 'restore', lastRestore: null });
    expect(audit.record).not.toHaveBeenCalled();
  });
});

it('takes only the three choices there are', async () => {
  const problems = (mode: unknown) => validate(plainToInstance(SaveDeviceInterruptionDto, { mode }));
  for (const mode of ['restore', 'off', 'none']) expect(await problems(mode)).toEqual([]);
  for (const mode of ['on', '', null, undefined]) expect(await problems(mode)).toHaveLength(1);
});
