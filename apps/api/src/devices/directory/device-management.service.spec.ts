import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceControlService } from '../flow/device-control.service';
import { DeviceReadService } from '../flow/device-read.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { FakeDeviceProvider, plugDescription } from '../testing/fake-device-provider.test-fixture';
import { DeviceLookupService } from './device-lookup.service';
import { DeviceManagementService } from './device-management.service';
import { DeviceViewService } from './device-view.service';

const same = (text: string) => ({ en: text, de: text });
const actor = { id: 9, authenticationMethod: 'session' } as never;
const device = { provider: 'fake', deviceId: 'plug' };

describe('the device management service', () => {
  let provider: FakeDeviceProvider;
  let watch: DeviceWatchService;
  let audit: { record: jest.Mock };
  let service: DeviceManagementService;
  let removed: string[];
  let renamed: [string, string][];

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
            { key: 'unlock', name: same('Unlock'), timeoutSeconds: 1, confirms: true, guard: { text: same('Really?') } },
          ],
        },
        ...rest,
      ],
    });
    removed = [];
    renamed = [];
    provider.remove = (async (id: string) => {
      removed.push(id);
    }) as never;
    (provider as unknown as { rename: unknown }).rename = async (id: string, name: string) => {
      renamed.push([id, name]);
    };
    registry.register('fake', provider).setReady(true);
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new DeviceManagementService(
      registry,
      new DeviceLookupService(registry),
      new DeviceControlService(registry),
      new DeviceReadService(registry, watch),
      new DeviceViewService(watch),
      {} as never,
      audit as never,
    );
  });

  afterEach(() => watch.onModuleDestroy());

  it('runs an action as a test and writes it to the audit log', async () => {
    const result = await service.runAction(device, { part: 'main', action: 'dim', arguments: { level: 40 } }, actor);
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

  it('shows the outcome of an argument that does not fit, and sends nothing', async () => {
    const result = await service.runAction(device, { part: 'main', action: 'dim', arguments: { level: 400 } }, actor);
    expect(result.outcome).toBe('refused');
    expect(provider.executed).toEqual([]);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failed' }));
  });

  it('refuses a guarded action that was not confirmed, without sending or auditing it', async () => {
    await expect(
      service.runAction(device, { part: 'main', action: 'unlock', arguments: {} }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.runAction(device, { part: 'main', action: 'unlock', arguments: {}, confirmed: false }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(provider.executed).toEqual([]);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('runs a guarded action once it was confirmed', async () => {
    const result = await service.runAction(
      device,
      { part: 'main', action: 'unlock', arguments: {}, confirmed: true },
      actor,
    );
    expect(result.outcome).toBe('confirmed');
    expect(provider.executed).toHaveLength(1);
  });

  it('runs an unguarded action without confirmation', async () => {
    await service.runAction(device, { part: 'main', action: 'toggle', arguments: {} }, actor);
    expect(provider.executed).toHaveLength(1);
  });

  it('says so when the device or action does not exist', async () => {
    await expect(
      service.runAction({ ...device, deviceId: 'nope' }, { part: 'main', action: 'on', arguments: {} }, actor),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.runAction(device, { part: 'main', action: 'nope', arguments: {} }, actor),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reads a value from the device itself', async () => {
    provider.set('power', 42);
    const { reading } = await service.readState(device, 'main', 'power');
    expect(reading).toMatchObject({ available: true, value: 42 });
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
});
