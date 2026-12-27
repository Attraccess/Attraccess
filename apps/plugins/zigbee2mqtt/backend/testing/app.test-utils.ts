// The plugin as a Nest app, over storage and brokers in memory and a fake Zigbee2MQTT. Without the access checks of the
// host; every request is of user 7.
import {
  createInMemoryPluginStorage,
  type DeviceProvider,
  type DeviceProviderRegistration,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import type { INestApplication } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { TIMINGS } from '../bridge/timings';
import { Zigbee2MqttController } from '../controller';
import plugin from '../plugin';
import { zigbeeStorage } from '../storage';
import { FakeBroker } from './fake-broker.test-utils';
import { TEST_TIMINGS } from './rig.test-utils';

interface PluginApp {
  app: INestApplication;
  broker: FakeBroker;
}

export async function bootPlugin(
  register: (provider: DeviceProvider) => DeviceProviderRegistration,
): Promise<PluginApp> {
  const { prototype } = Zigbee2MqttController;
  const routes = Object.getOwnPropertyNames(prototype).map((name) => Reflect.get(prototype, name) as unknown);
  for (const target of [Zigbee2MqttController, ...routes.filter((route) => typeof route === 'function')]) {
    Reflect.deleteMetadata(GUARDS_METADATA, target as object);
    Reflect.deleteMetadata(INTERCEPTORS_METADATA, target as object);
  }
  const broker = new FakeBroker();
  const { storage, persistence } = createInMemoryPluginStorage(zigbeeStorage);
  const context = {
    storage,
    persistence,
    logger: { warn: jest.fn(), error: jest.fn() },
    mqtt: broker,
    getMqttServerConfig: async (id: number) => ({ id, name: 'Workshop' }),
    devices: { register },
  } as unknown as PluginContext;
  const moduleRef = await Test.createTestingModule({ imports: [plugin.register(context)] })
    .overrideProvider(TIMINGS)
    .useValue(TEST_TIMINGS)
    .compile();
  const app = moduleRef.createNestApplication();
  app.use((request: { user?: object }, _response: unknown, next: () => void) => {
    request.user = { id: 7 };
    next();
  });
  await app.init();
  return { app, broker };
}
