// The plugin in a Nest host with the API's device services: a session metered from a Shelly's energy counter, and a
// switch that a flow turns.
import type { DeviceProvider, PluginContext } from '@attraccess/plugins-backend-sdk';
import { createInMemoryPluginStorage } from '@attraccess/plugins-backend-sdk';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DeviceFlowRig } from '../../../api/src/devices/testing/device-flow-rig.test-fixture';
import { ShellySessionService } from '../backend/communication/session.service';
import { DeviceRegistryService } from '../backend/devices/registry/service';
import { shellyStorage } from '../backend/devices/registry/storage';
import plugin from '../backend/plugin';
import { FakeShelly, fetchVia, until } from '../backend/testing/fake-shelly.test-utils';

const ADDRESS = '192.0.2.7';

describe('a Shelly in flows', () => {
  const realFetch = global.fetch;
  const rig = new DeviceFlowRig();
  const network: Record<string, FakeShelly> = {};
  let app: INestApplication;
  let fake: FakeShelly;

  beforeAll(async () => {
    fake = await FakeShelly.start();
    fake.status = { 'switch:0': { output: false, apower: 5, aenergy: { total: 1_000_500 } } };
    network[ADDRESS] = fake;
    global.fetch = fetchVia(network);
    const { storage, persistence } = createInMemoryPluginStorage(shellyStorage);
    const context = {
      storage,
      persistence,
      logger: { warn: jest.fn() },
      liveUpdates: { register: () => undefined },
      devices: { register: (provider: DeviceProvider) => rig.registry.register('shelly', provider) },
    } as unknown as PluginContext;
    const moduleRef = await Test.createTestingModule({ imports: [plugin.register(context)] }).compile();
    app = moduleRef.createNestApplication();
    app.get(ShellySessionService).rpcUrl = () => fake.rpcUrl;
    await app.init();
    await app.get(DeviceRegistryService).register({
      name: 'Plug',
      ipAddress: ADDRESS,
      hardwareId: fake.mac,
      generation: 2,
      model: 'SNPL-00112EU',
      authState: 'none',
      lastProbeAt: null,
      lastProbeError: null,
    });
    const provider = rig.registry.get('shelly')?.provider;
    await until(async () => (await provider?.list())?.[0]?.parts.length, 'the parts of the device');
  });

  afterAll(async () => {
    await rig.stop();
    await app.close();
    await fake.stop();
    global.fetch = realFetch;
  });

  it('meters from the exact counter, and never 0 while the device is offline', async () => {
    const energy = { provider: 'shelly', deviceId: fake.mac, part: 'switch:0', state: 'energy' };
    await expect(rig.reads.read(energy)).resolves.toMatchObject({ available: true, value: 1000.5, unit: 'kWh' });
    fake.status = { 'switch:0': { output: true, apower: 5, aenergy: { total: 1_002_845.678 } } };
    await expect(rig.reads.read(energy)).resolves.toMatchObject({ available: true, value: 1002.845678 });

    delete network[ADDRESS];
    fake.silent = true;
    await expect(rig.reads.read(energy)).resolves.toMatchObject({ available: false, value: null });
    network[ADDRESS] = fake;
    fake.silent = false;
  }, 15_000);
});
