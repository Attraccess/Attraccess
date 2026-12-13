import type { DeviceProvider, PluginContext } from '@attraccess/plugins-backend-sdk';
import { createInMemoryPluginStorage } from '@attraccess/plugins-backend-sdk';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shellyStorage } from './devices/registry/storage';
import plugin from './plugin';

const read = (name: string) => JSON.parse(readFileSync(join(__dirname, '..', name), 'utf8'));

describe('shelly plugin backend', () => {
  it('offers its devices while it runs, and has no flow nodes of its own', async () => {
    const said: string[] = [];
    const { storage, persistence } = createInMemoryPluginStorage(shellyStorage);
    const context = {
      logger: { warn: jest.fn() },
      storage,
      persistence,
      liveUpdates: { register: jest.fn() },
      devices: {
        register: (provider: DeviceProvider) => {
          said.push(`registered ${provider.name}`);
          return {
            setReady: (ready: boolean) => void said.push(`ready ${ready}`),
            changed: () => void said.push('changed'),
            unregister: () => void said.push('unregistered'),
          };
        },
      },
    } as unknown as PluginContext;
    const moduleRef = await Test.createTestingModule({ imports: [plugin.register(context)] }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    await app.close();
    expect(said).toEqual(['registered Shelly', 'ready true', 'unregistered']);
    expect(plugin.flowNodes).toBeUndefined();
  });

  it('asks for the same permissions in both manifests', () => {
    const permissions = ['PLUGIN_STORAGE', 'MANAGE_SECRETS', 'ACCESS_MQTT_SERVERS'];
    expect(read('package.json').attraccess.permissions).toEqual(permissions);
    expect(read('plugin.json').permissions).toEqual(permissions);
  });
});
