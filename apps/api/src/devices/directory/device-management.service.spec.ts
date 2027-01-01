import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { postgresErrorClassifier } from '../../database/postgres/postgres-errors';
import { registerPersistenceErrorClassifier } from '../../database/persistence-errors';
import { INVALID_DATABASE_INPUT_MESSAGE } from '../../exceptions/persistence-error.filter';
import { CustomDeviceRig, FakeHttpDevice } from '../custom/testing/custom-device-rig.test-fixture';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceControlService } from '../flow/device-control.service';
import { DeviceReadService } from '../flow/device-read.service';
import { DeviceProviderRegistry, DeviceProviderUnavailableError } from '../provider-registry.service';
import { testPictures } from '../pictures/device-picture.test-fixture';
import { InMemoryDesiredStateStore } from '../testing/desired-state-store.test-fixture';
import { FakeDeviceProvider, plugDescription } from '../testing/fake-device-provider.test-fixture';
import { DeviceLookupService } from './device-lookup.service';
import { auditedArguments, DeviceManagementService } from './device-management.service';
import { DeviceViewService } from './device-view.service';

const same = (text: string) => ({ en: text, de: text });
const actor = { id: 9, authenticationMethod: 'session' } as never;
const device = { provider: 'fake', deviceId: 'plug' };
const none: ReadonlySet<string> = new Set();

describe('the device management service', () => {
  let provider: FakeDeviceProvider;
  let watch: DeviceWatchService;
  let audit: { record: jest.Mock };
  let service: DeviceManagementService;
  let removed: string[];
  let renamed: [string, string][];
  let pictures: ReturnType<typeof testPictures>;
  let desired: InMemoryDesiredStateStore;

  beforeEach(() => {
    const registry = new DeviceProviderRegistry();
    watch = new DeviceWatchService(registry);
    const base = plugDescription();
    const [socket, ...rest] = base.parts;
    provider = new FakeDeviceProvider({
      ...base,
      removable: true,
      renamable: true,
      parts: [
        {
          ...socket,
          actions: [
            ...socket.actions,
            {
              key: 'unlock',
              name: same('Unlock'),
              timeoutSeconds: 1,
              confirms: true,
              guard: { text: same('Really?') },
            },
          ],
        },
        ...rest,
      ],
    });
    removed = [];
    renamed = [];
    (provider as unknown as { remove: unknown }).remove = async (id: string) => {
      removed.push(id);
    };
    (provider as unknown as { rename: unknown }).rename = async (id: string, name: string) => {
      renamed.push([id, name]);
    };
    registry.register('fake', provider).setReady(true);
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    pictures = testPictures(registry);
    desired = new InMemoryDesiredStateStore();
    service = new DeviceManagementService(
      registry,
      new DeviceLookupService(registry),
      new DeviceControlService(registry, {} as never),
      new DeviceReadService(registry, watch),
      new DeviceViewService(watch),
      {} as never,
      {} as never,
      pictures.service,
      audit as never,
      desired,
    );
  });

  afterEach(() => watch.onModuleDestroy());

  describe('what flows set last', () => {
    beforeEach(() => desired.saveMode(device, 'off'));

    it('goes with the device, and its setting too', async () => {
      await service.remove(device, actor, none);
      expect(await desired.interruption(device)).toEqual({ mode: 'restore', lastRestore: null });
    });

    it('does not make a deletion fail that worked', async () => {
      jest.spyOn(desired, 'forget').mockRejectedValue(new Error('no database'));
      await expect(service.remove(device, actor, none)).resolves.toBeUndefined();
    });
  });

  describe('the uploaded picture', () => {
    const upload = () => pictures.store.saveUpload({ ...device, filename: 'own.webp' });

    it('goes with the device', async () => {
      await upload();
      await service.remove(device, actor, none);
      expect(await pictures.store.uploads([device])).toEqual([]);
    });

    it('stays when the device cannot be deleted', async () => {
      await upload();
      (provider as unknown as { remove: unknown }).remove = async () => {
        throw new Error('the sidecar broke');
      };
      await expect(service.remove(device, actor, none)).rejects.toBeInstanceOf(BadGatewayException);
      expect(await pictures.store.uploads([device])).toHaveLength(1);
    });

    it('does not make a deletion fail that worked', async () => {
      jest.spyOn(pictures.store, 'removeUpload').mockRejectedValue(new Error('no database'));
      await expect(service.remove(device, actor, none)).resolves.toBeUndefined();
      expect(removed).toEqual([device.deviceId]);
    });
  });

  it('runs an action as a test and writes it to the audit log', async () => {
    const result = await service.runAction(
      device,
      { part: 'main', action: 'dim', arguments: { level: 40 } },
      actor,
      none,
    );
    expect(result).toMatchObject({ outcome: 'confirmed', reason: null });
    expect(provider.executed[0]).toMatchObject({ origin: 'test', arguments: { level: 40 }, flow: null });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'device.action_tested',
        outcome: 'succeeded',
        details: expect.objectContaining({ actionName: 'Dim', arguments: '{"level":40}', actionOutcome: 'confirmed' }),
      }),
    );
  });

  it('hands on why an action did not work in both languages, when the device has a sentence', async () => {
    const run = () => service.runAction(device, { part: 'main', action: 'dim', arguments: { level: 40 } }, actor, none);
    const reasonText = { en: 'The lid is open.', de: 'Der Deckel ist offen.' };
    provider.answer = async () => ({ outcome: 'rejected', reason: reasonText.en, reasonText });
    await expect(run()).resolves.toMatchObject({ outcome: 'rejected', reason: reasonText.en, reasonText });
    provider.answer = async () => ({ outcome: 'rejected', reason: 'busy' });
    await expect(run()).resolves.toMatchObject({ reason: 'busy', reasonText: null });
  });

  it('refuses an argument that does not fit with a 400, and neither sends nor audits it', async () => {
    const run = (level: unknown) =>
      service.runAction(device, { part: 'main', action: 'dim', arguments: { level } }, actor, none);
    await expect(run(400)).rejects.toMatchObject({
      status: 400,
      response: {
        code: 'DEVICE_ACTION_ARGUMENT_INVALID',
        argument: 'level',
        message: '"Level" must be from 0 to 100, not 400.',
        text: { de: '"Level" muss von 0 bis 100 sein, nicht 400.' },
      },
    });
    await expect(run('a lot')).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.runAction(device, { part: 'main', action: 'dim', arguments: {} }, actor, none),
    ).rejects.toMatchObject({ status: 400, response: { message: '"Level" is missing.' } });
    expect(provider.executed).toEqual([]);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('sends and audits the arguments as the action takes them', async () => {
    await service.runAction(device, { part: 'main', action: 'dim', arguments: { level: '33.3' } }, actor, none);
    expect(provider.executed[0].arguments).toEqual({ level: 33 });
    expect(audit.record.mock.calls[0][0].details.arguments).toBe('{"level":33}');
  });

  it('refuses a guarded action that was not confirmed, without sending or auditing it', async () => {
    await expect(
      service.runAction(device, { part: 'main', action: 'unlock', arguments: {} }, actor, none),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.runAction(device, { part: 'main', action: 'unlock', arguments: {}, confirmed: false }, actor, none),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(provider.executed).toEqual([]);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('runs a guarded action once it was confirmed', async () => {
    const result = await service.runAction(
      device,
      { part: 'main', action: 'unlock', arguments: {}, confirmed: true },
      actor,
      none,
    );
    expect(result.outcome).toBe('confirmed');
    expect(provider.executed).toHaveLength(1);
  });

  it('runs an unguarded action without confirmation', async () => {
    await service.runAction(device, { part: 'main', action: 'toggle', arguments: {} }, actor, none);
    expect(provider.executed).toHaveLength(1);
  });

  it('tells a device that is not there or cannot be read in both languages', async () => {
    const rename = (of: typeof device) => service.rename(of, 'New', actor, none);
    await expect(rename({ ...device, deviceId: 'nope' })).rejects.toMatchObject({
      status: 404,
      response: { message: 'There is no such device.', text: { de: 'Dieses Gerät gibt es nicht.' } },
    });
    jest.spyOn(provider, 'describe').mockRejectedValue(new Error('down'));
    await expect(rename(device)).rejects.toMatchObject({
      status: 502,
      response: { message: 'The devices of this provider cannot be reached now.', text: { de: expect.any(String) } },
    });
  });

  it('says so when the device or action does not exist', async () => {
    await expect(
      service.runAction({ ...device, deviceId: 'nope' }, { part: 'main', action: 'on', arguments: {} }, actor, none),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.runAction(device, { part: 'main', action: 'nope', arguments: {} }, actor, none),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reads a value from the device itself', async () => {
    provider.set('power', 42);
    const { reading } = await service.readState(device, 'main', 'power', none);
    expect(reading).toMatchObject({ available: true, value: 42 });
  });

  it('reads a value without waiting for a state of the device that never reports', async () => {
    jest.useFakeTimers();
    try {
      // "energy", "alarm" and "mode" never report; the device answers "on" at once.
      provider.set('on', true);
      const describe = jest.spyOn(provider, 'describe');
      let read: unknown = null;
      void service.readState(device, 'main', 'on', none).then((answer) => (read = answer));
      await jest.advanceTimersByTimeAsync(10);
      expect(read).toMatchObject({ reading: { available: true, value: true } });
      expect(describe).toHaveBeenCalledTimes(1);
      // The device is observed as by its page, so the value is its last known one.
      expect(provider.focus.get('plug')).toBe('all');
      expect(watch.model('fake', 'plug')?.latest('main', 'on')).toMatchObject({ value: true });
    } finally {
      jest.useRealTimers();
    }
  });

  it('says so when the state does not exist, without asking the device', async () => {
    const read = jest.spyOn(provider, 'read');
    await expect(service.readState(device, 'main', 'nope', none)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.readState(device, 'nope', 'on', none)).rejects.toBeInstanceOf(NotFoundException);
    expect(read).not.toHaveBeenCalled();
  });

  it('renames and deletes through the provider, and audits both', async () => {
    await service.rename(device, 'Bench plug', actor, new Set());
    await service.remove(device, actor, new Set());
    expect(renamed).toEqual([['plug', 'Bench plug']]);
    expect(removed).toEqual(['plug']);
    expect(audit.record.mock.calls.map(([entry]) => entry.action)).toEqual(['device.renamed', 'device.deleted']);
  });

  it('refuses to rename or delete what the provider did not allow', async () => {
    provider.devices.set('plug', { ...plugDescription(), removable: false, renamable: false });
    await expect(service.rename(device, 'x', actor, new Set())).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove(device, actor, new Set())).rejects.toBeInstanceOf(ConflictException);
    expect(removed).toEqual([]);
  });

  it('asks for the permissions of the provider on top of the one of the endpoint', async () => {
    (provider as { permissions?: unknown }).permissions = { remove: ['fake.commission'], rename: ['fake.manage'] };
    await expect(service.rename(device, 'x', actor, new Set(['fake.commission']))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.remove(device, actor, new Set(['fake.manage']))).rejects.toBeInstanceOf(ForbiddenException);
    expect(removed).toEqual([]);
    expect(renamed).toEqual([]);
    await service.rename(device, 'x', actor, new Set(['fake.manage']));
    await service.remove(device, actor, new Set(['fake.commission']));
    expect(renamed).toEqual([['plug', 'x']]);
    expect(removed).toEqual(['plug']);
  });

  it('asks for the permissions of the provider to test an action or read a value, before anything happens', async () => {
    (provider as { permissions?: unknown }).permissions = { execute: ['fake.command'], read: ['fake.read'] };
    const describe = jest.spyOn(provider, 'describe');
    const run = (held: ReadonlySet<string>) =>
      service.runAction(device, { part: 'main', action: 'toggle', arguments: {} }, actor, held);
    await expect(run(new Set(['fake.read']))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.readState(device, 'main', 'power', new Set(['fake.command']))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(describe).not.toHaveBeenCalled();
    expect(provider.executed).toEqual([]);
    expect(audit.record).not.toHaveBeenCalled();
    await expect(run(new Set(['fake.command']))).resolves.toMatchObject({ outcome: 'confirmed' });
    provider.set('power', 7);
    await expect(service.readState(device, 'main', 'power', new Set(['fake.read']))).resolves.toMatchObject({
      reading: { value: 7 },
    });
  });

  it('writes only the declared arguments to the audit log, and of a text only that it was given', async () => {
    await service.runAction(
      device,
      { part: 'main', action: 'dim', arguments: { level: 40, note: '4711', pin: '1234' } },
      actor,
      none,
    );
    const [[entry]] = audit.record.mock.calls;
    expect(entry.details.arguments).toBe('{"level":40,"note":"…"}');
    expect(JSON.stringify(entry)).not.toContain('4711');
    expect(JSON.stringify(entry)).not.toContain('1234');
  });

  it('keeps choices, switches and numbers in the audit log, and leaves out what the action does not take', () => {
    const action = {
      key: 'set',
      name: same('Set'),
      timeoutSeconds: 1,
      confirms: true,
      arguments: [
        { key: 'mode', name: same('Mode'), type: 'choice', options: [{ value: 'eco', name: same('Eco') }] },
        { key: 'on', name: same('On'), type: 'boolean' },
        { key: 'code', name: same('Code'), type: 'text' },
      ],
    } as const;
    expect(auditedArguments(action as never, { mode: 'eco', on: false, extra: 'x' })).toBe('{"mode":"eco","on":false}');
    expect(auditedArguments({ ...action, arguments: undefined } as never, { code: 'x' })).toBe('{}');
  });

  describe('what a provider answers to a rename or delete', () => {
    it.each([
      [
        'its own answer, such as a name it does not take',
        new BadRequestException('name: too long'),
        BadRequestException,
      ],
      ['its own answer, such as a device that left', new NotFoundException('gone'), NotFoundException],
      [
        'a provider that cannot be reached',
        new DeviceProviderUnavailableError('fake', 'provider_unavailable', 'x'),
        BadGatewayException,
      ],
      ['anything else', new Error('the sidecar broke'), BadGatewayException],
    ])('passes on %s', async (_what, thrown, answered) => {
      (provider as unknown as { rename: unknown }).rename = async () => {
        throw thrown;
      };
      await expect(service.rename(device, 'x', actor, none)).rejects.toBeInstanceOf(answered);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each([
      ['22021', 400, INVALID_DATABASE_INPUT_MESSAGE],
      ['25006', 502, 'The device could not be changed.'],
    ])('never tells what the database said (%s)', async (code, status, message) => {
      registerPersistenceErrorClassifier(postgresErrorClassifier);
      (provider as unknown as { rename: unknown }).rename = async () => {
        throw Object.assign(new Error('what the database said'), { code });
      };
      await expect(service.rename(device, 'x', actor, none)).rejects.toMatchObject({ status, message });
    });
  });
});

describe('the device management service with HTTP and MQTT devices', () => {
  let rig: CustomDeviceRig;
  let watch: DeviceWatchService;
  let audit: { record: jest.Mock };
  let service: DeviceManagementService;
  let web: FakeHttpDevice;

  beforeEach(async () => {
    rig = new CustomDeviceRig();
    watch = new DeviceWatchService(rig.registry);
    web = await new FakeHttpDevice().start();
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new DeviceManagementService(
      rig.registry,
      new DeviceLookupService(rig.registry),
      new DeviceControlService(rig.registry, {} as never),
      new DeviceReadService(rig.registry, watch),
      new DeviceViewService(watch),
      rig.httpDevices,
      rig.mqttDevices,
      rig.pictures.service,
      audit as never,
      new InMemoryDesiredStateStore(),
    );
  });

  afterEach(async () => {
    watch.onModuleDestroy();
    rig.stop();
    await web.stop();
  });

  const httpDevice = () =>
    rig.addHttp(
      {
        connections: [{ id: 'web', baseUrl: web.url }],
        actions: [{ key: 'open', name: 'Open', request: { connectionId: 'web', path: '/open' } }],
      },
      'Door',
    );

  it('renames an HTTP device through its service, which keeps its definition', async () => {
    const deviceId = await httpDevice();
    await service.rename({ provider: 'http', deviceId }, 'Front door', actor, none);
    expect(await rig.httpDevices.get(deviceId)).toMatchObject({ name: 'Front door' });
    expect(rig.recorded.map(({ action }) => action)).toEqual(['custom_device.created', 'custom_device.updated']);
  });

  it('deletes an HTTP device through its service, with one entry in the audit log', async () => {
    const deviceId = await httpDevice();
    await rig.pictures.store.saveUpload({ provider: 'http', deviceId, filename: 'own.webp' });
    await service.remove({ provider: 'http', deviceId }, actor, none);
    expect(await rig.httpDevices.record(deviceId)).toBeNull();
    expect(await rig.pictures.store.uploads([{ provider: 'http', deviceId }])).toEqual([]);
    expect(rig.recorded.map(({ action }) => action)).toEqual(['custom_device.created', 'custom_device.deleted']);
    expect(rig.recorded[1]).toMatchObject({ actor });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not delete an HTTP device asked for as an MQTT one', async () => {
    const deviceId = await httpDevice();
    await expect(service.remove({ provider: 'mqtt', deviceId }, actor, none)).rejects.toBeInstanceOf(NotFoundException);
    expect(await rig.httpDevices.record(deviceId)).not.toBeNull();
  });

  it('runs an action of an HTTP device without asking for a confirmation, even one that was a lock', async () => {
    const deviceId = await httpDevice();
    const body = { part: 'main', action: 'open', arguments: {} };
    const result = await service.runAction({ provider: 'http', deviceId }, body, actor, none);
    expect(result.outcome).toBe('confirmed');
    expect(web.requests.map(({ url }) => url)).toEqual(['/open']);
  });
});
