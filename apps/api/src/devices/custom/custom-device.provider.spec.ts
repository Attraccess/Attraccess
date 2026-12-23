import type { HttpDeviceDefinitionInput, MqttDeviceDefinitionInput } from '@attraccess/application-models';
import { resolve } from 'node:path';
import { runDeviceSemantics } from '../testing/device-semantics.test-cases';
import { BROKER, CustomDeviceRig, FakeHttpDevice } from './testing/custom-device-rig.test-fixture';

const sdkLib = resolve(__dirname, '../../../../../libs/plugins-backend-sdk/src/lib');
const { runDeviceProviderContract } = require(resolve(sdkLib, 'plugin-devices-contract.test-cases')) as {
  runDeviceProviderContract: (name: string, createHarness: () => Promise<object>) => void;
};

describe('the pictures of MQTT devices', () => {
  it.each(['esphome', 'tasmota', 'zigbee2mqtt'])('hands over the logo %s, which can be stored', async (key) => {
    const rig = new CustomDeviceRig();
    const subject = { provider: 'mqtt', deviceId: 'a', picture: { logo: key } };
    await rig.pictures.service.view(subject);
    await rig.pictures.service.settled();
    expect((await rig.pictures.service.view(subject)).images).toEqual([expect.objectContaining({ source: 'logo' })]);
    rig.stop();
  });
});

const UNKNOWN_ID = '5f0f1d0e-6f0b-4a53-9a53-0a1b2c3d4e5f';

const viaMqtt: MqttDeviceDefinitionInput = {
  serverId: BROKER,
  states: [
    {
      key: 'power',
      name: 'Power',
      type: 'number',
      unit: 'W',
      path: 'ENERGY.Power',
      source: { topic: 'plug/sensor' },
    },
  ],
  events: [{ key: 'message', name: 'Message', topic: 'plug/#' }],
  actions: [{ key: 'on', name: 'On', request: { topic: 'plug/power', payload: 'ON' } }],
};

const viaHttp = (baseUrl: string): HttpDeviceDefinitionInput => ({
  connections: [{ id: 'web', baseUrl }],
  states: [
    {
      key: 'power',
      name: 'Power',
      type: 'number',
      path: 'power',
      source: { connectionId: 'web', path: '/status', pollSeconds: 5 },
    },
  ],
  actions: [{ key: 'on', name: 'On', request: { connectionId: 'web', path: '/on' } }],
});

async function mqttDevice() {
  const rig = new CustomDeviceRig();
  const deviceId = await rig.addMqtt(viaMqtt);
  const report = (value: number) => rig.broker.send(BROKER, 'plug/sensor', { ENERGY: { Power: value } }, true);
  return { rig, deviceId, report };
}

async function httpDevice() {
  const rig = new CustomDeviceRig();
  const device = await new FakeHttpDevice().start();
  let power = 10;
  device.answer = (_request, response) => response.end(JSON.stringify({ power }));
  const deviceId = await rig.addHttp(viaHttp(device.url));
  const stop = async () => {
    rig.stop();
    await device.stop();
  };
  return { rig, device, deviceId, report: (value: number) => void (power = value), stop };
}

runDeviceProviderContract('an MQTT device', async () => {
  const { rig, deviceId, report } = await mqttDevice();
  return {
    provider: rig.mqtt,
    deviceId,
    unknownDeviceId: UNKNOWN_ID,
    report: () => report(12),
    disconnect: () => rig.broker.disconnect(BROKER),
    reconnect: () => rig.broker.reconnect(BROKER),
    stop: () => rig.stop(),
  };
});

runDeviceProviderContract('an HTTP device', async () => {
  const { rig, device, deviceId, report, stop } = await httpDevice();
  return {
    provider: rig.http,
    deviceId,
    unknownDeviceId: 'not-even-a-uuid',
    report: () => report(12),
    disconnect: () => device.stop(),
    reconnect: async () => void (await device.start()),
    stop,
  };
});

runDeviceSemantics('an MQTT device', async () => {
  const { rig, deviceId, report } = await mqttDevice();
  return {
    provider: rig.mqtt,
    deviceId,
    number: { part: 'main', state: 'power' },
    report,
    disconnect: () => rig.broker.disconnect(BROKER),
    reconnect: (value) => {
      report(value);
      rig.broker.reconnect(BROKER);
    },
    remove: () => rig.mqttDevices.remove(deviceId, { id: 1, authenticationMethod: 'session' }),
    stop: () => rig.stop(),
  };
});

runDeviceSemantics('an HTTP device', async () => {
  const { rig, device, deviceId, report, stop } = await httpDevice();
  return {
    provider: rig.http,
    deviceId,
    number: { part: 'main', state: 'power' },
    report,
    disconnect: () => device.stop(),
    reconnect: async (value) => {
      report(value);
      await device.start();
    },
    remove: () => rig.httpDevices.remove(deviceId, { id: 1, authenticationMethod: 'session' }),
    stop,
  };
});

describe('the providers of HTTP and MQTT devices', () => {
  it('are two, each with the devices of its own kind', async () => {
    const rig = new CustomDeviceRig();
    const http = await rig.addHttp(viaHttp('http://127.0.0.1:9'), 'Meter');
    const mqtt = await rig.addMqtt(viaMqtt, 'Plug');
    try {
      expect(rig.registry.all().map(({ key, provider }) => [key, provider.name])).toEqual([
        ['http', 'HTTP device'],
        ['mqtt', 'MQTT device'],
      ]);
      expect((await rig.http.list()).map(({ id }) => id)).toEqual([http]);
      expect((await rig.mqtt.list()).map(({ id }) => id)).toEqual([mqtt]);
      expect(await rig.http.describe(mqtt)).toBeNull();
      expect(await rig.mqtt.describe(http)).toBeNull();
      expect(await rig.http.describe(http)).toMatchObject({ id: http, name: 'Meter' });
      await expect(
        rig.http.execute({ deviceId: mqtt, part: 'main', action: 'on', arguments: {}, origin: 'flow' } as never),
      ).resolves.toMatchObject({ outcome: 'refused' });
    } finally {
      rig.stop();
    }
  });

  it('leave out a device that cannot be described instead of failing for all of them', async () => {
    const rig = new CustomDeviceRig();
    const good = await rig.addHttp(viaHttp('http://127.0.0.1:9'), 'Meter');
    // What an older version stored: a state of a kind that does not exist any more, without the fields of today.
    const stale = 'a0a0a0a0-0000-4000-8000-000000000001';
    await rig.httpStore.create(stale, {
      name: 'Stale',
      definition: {
        connections: [],
        states: [{ key: 'x', type: 'string' }],
        actions: [{ key: 'y' }],
      } as never,
    });
    try {
      expect((await rig.http.list()).map(({ id }) => id)).toEqual([good]);
    } finally {
      rig.stop();
    }
  });
});
