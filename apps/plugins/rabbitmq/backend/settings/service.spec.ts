import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { HttpException } from '@nestjs/common';
import { RabbitmqDetectionService } from '../detection/service';
import { RabbitmqSettingsService } from './service';
import { memoryStorage } from './storage.test-fixture';

describe('RabbitmqSettingsService', () => {
  let useTls: boolean;
  let found: boolean;
  let context: PluginContext;
  let detection: RabbitmqDetectionService;
  let service: RabbitmqSettingsService;

  beforeEach(() => {
    useTls = false;
    found = true;
    context = {
      getMqttServerConfig: jest.fn(async () =>
        found ? { id: 3, name: 'B', host: 'broker.invalid', port: 1883, useTls, username: null, password: null } : null,
      ),
      storage: memoryStorage().storage,
    } as unknown as PluginContext;
    detection = new RabbitmqDetectionService(context);
    service = new RabbitmqSettingsService(context, detection);
  });

  it('answers the defaults of the management API until a port is saved', async () => {
    expect(await service.get(3)).toEqual({ mqttServerId: 3, managementPort: null, defaultManagementPort: 15672 });
    useTls = true;
    expect(await service.get(3)).toMatchObject({ managementPort: null, defaultManagementPort: 15671 });
  });

  it('stores the port per server, changes it and clears it again', async () => {
    expect(await service.update(3, { managementPort: 25672 })).toMatchObject({ managementPort: 25672 });
    expect(await service.update(3, { managementPort: 25673 })).toMatchObject({ managementPort: 25673 });
    expect(await service.get(3)).toMatchObject({ managementPort: 25673 });
    expect(await service.update(3, { managementPort: null })).toMatchObject({ managementPort: null });
  });

  it.each([0, 65536, 99999, 1.5, -1, NaN, '15672' as never])('refuses the port %s', async (managementPort) => {
    await expect(service.update(3, { managementPort })).rejects.toBeInstanceOf(HttpException);
    expect((await service.get(3)).managementPort).toBeNull();
  });

  it('answers 404 for an unknown server and stores nothing', async () => {
    found = false;
    await expect(service.update(9, { managementPort: 1234 })).rejects.toMatchObject({ status: 404 });
    await expect(service.get(9)).rejects.toMatchObject({ status: 404 });
  });

  it('makes the next detection probe again on the new port', async () => {
    const forget = jest.spyOn(detection, 'forget');
    await service.update(3, { managementPort: 25672 });
    expect(forget).toHaveBeenCalledWith(3);
  });
});
