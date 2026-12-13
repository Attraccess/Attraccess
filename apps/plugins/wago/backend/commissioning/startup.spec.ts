import { createWagoTestStorage } from '../storage/testing';
import { Test, TestingModule } from '@nestjs/testing';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PluginContext, PluginLiveTopic } from '@attraccess/plugins-backend-sdk';
import plugin from '../plugin';
import { HostModule } from '../host-module.test-fixture';
import { WagoDeviceProvider } from '../devices/device-provider.service';
import { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';
import { WagoCommissioningService } from './service';

it('boots the commissioning plugin and empty artifact catalog without privileged host-provider resolution', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wago-startup-fixture-'));
  const storageRoot = process.env.STORAGE_ROOT;
  process.env.STORAGE_ROOT = directory;
  const wagoStorage = createWagoTestStorage();
  const get = jest.fn(() => {
    throw new Error('RESOLVE_HOST_PROVIDERS not granted');
  });
  const registerLiveTopic = jest.fn((_topic: PluginLiveTopic) => () => undefined);
  const registration = { changed: jest.fn(), setReady: jest.fn(), unregister: jest.fn() };
  const register = jest.fn(() => registration);
  const context = {
    devices: { register },
    storage: wagoStorage.storage,
    persistence: wagoStorage.persistence,
    get,
    secrets: { encrypt: (value: string) => `fixture:${value}`, decrypt: (value: string) => value.slice(8) },
    mqtt: { subscribe: jest.fn().mockResolvedValue({ unsubscribe: jest.fn() }), publish: jest.fn() },
    liveUpdates: { register: registerLiveTopic },
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  } as unknown as PluginContext;
  let module: TestingModule | undefined;
  try {
    expect(plugin.flowNodes).toBeUndefined();
    module = await Test.createTestingModule({ imports: [HostModule, plugin.register(context)] }).compile();
    await module.init();
    expect(registerLiveTopic.mock.calls.map(([topic]) => topic.topic)).toEqual([
      'controllers',
      'commissioning-sessions',
      'diagnostics',
      'configuration-baseline',
      'configuration-revisions',
      'commissioning-verification',
      'runtime-update',
      'managed-access',
      'network-change',
    ]);
    expect(await module.get(WagoRuntimeArtifactsService).current()).toBeNull();
    expect(await module.get(WagoCommissioningService).support()).toMatchObject({
      firmwareBaseline: '31',
      ready: false,
    });
    expect(register).toHaveBeenCalledWith(module.get(WagoDeviceProvider));
    expect(registration.setReady).toHaveBeenLastCalledWith(true);
    expect(get).not.toHaveBeenCalled();
    expect(context.mqtt.subscribe).not.toHaveBeenCalled();
  } finally {
    await module?.close();
    expect(registration.unregister).toHaveBeenCalled();
    if (storageRoot === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = storageRoot;
    await rm(directory, { recursive: true, force: true });
  }
});
