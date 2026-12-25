// The plugin in a Nest host with the API's device services: a session metered from the energy counter of a plug.
import type { INestApplication } from '@nestjs/common';
import { DeviceFlowRig } from '../../../api/src/devices/testing/device-flow-rig.test-fixture';
import { BridgesService } from '../backend/bridge/bridges.service';
import { bootPlugin } from '../backend/testing/app.test-utils';
import { fakeDevice } from '../backend/testing/devices.fixture';
import { FakeZ2m } from '../backend/testing/fake-z2m.test-utils';
import { until } from '../backend/testing/rig.test-utils';
import { SHELLY_EXPOSES } from '../backend/testing/shelly.fixture';

const RELAY = '0x00158d0001111111';

describe('a Zigbee plug in flows', () => {
  const rig = new DeviceFlowRig();
  let app: INestApplication;
  let z2m: FakeZ2m;

  beforeAll(async () => {
    const booted = await bootPlugin((provider) => rig.registry.register('zigbee2mqtt', provider));
    app = booted.app;
    z2m = new FakeZ2m(booted.broker);
    z2m.devices = [fakeDevice(RELAY, 'Table saw', SHELLY_EXPOSES['S4SW-002P16EU-SWITCH'])];
    z2m.online();
    const connection = await app.get(BridgesService).create({ mqttServerId: 1, baseTopic: 'zigbee2mqtt' });
    await until(() => connection.online && connection.inventory !== null);
  }, 120_000);
  afterAll(async () => {
    await rig.stop();
    await app.close();
    z2m.close();
  });

  it('meters a session from the counter of its channel, and never 0 while the device is away', async () => {
    const energy = { provider: 'zigbee2mqtt', deviceId: RELAY, part: 'l2', state: 'energy' };
    // Offered for billing at all: the state is a counter that only goes up.
    const [device] = (await rig.registry.get('zigbee2mqtt')?.provider.list()) ?? [];
    const counter = device.parts.find(({ key }) => key === 'l2')?.states.find(({ key }) => key === 'energy');
    expect(counter).toMatchObject({ unit: 'kWh', cumulative: true, readable: true });

    z2m.cache.set('Table saw', { energy_l1: 7, energy_l2: 1000.5 });
    const start = await rig.reads.read(energy);
    expect(start).toMatchObject({ available: true, value: 1000.5, unit: 'kWh' });
    z2m.cache.set('Table saw', { energy_l1: 9, energy_l2: 1002.75 });
    const end = await rig.reads.read(energy);
    expect(end).toMatchObject({ available: true, value: 1002.75 });
    expect(Number(end.value) - Number(start.value)).toBeCloseTo(2.25);

    z2m.silent = true;
    await expect(rig.reads.read(energy)).resolves.toMatchObject({ available: false, value: null });
    z2m.silent = false;
    z2m.offline();
    await expect(rig.reads.read(energy)).resolves.toMatchObject({ available: false, value: null });
  }, 15_000);
});
