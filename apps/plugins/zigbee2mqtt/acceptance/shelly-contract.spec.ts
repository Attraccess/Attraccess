// The Shelly plugin moves a Shelly to Zigbee through these routes and keys, and either plugin may be the older one.
// A test that fails here says that a published Shelly plugin would stop working: only add, never change or remove.
import type { DeviceProvider } from '@attraccess/plugins-backend-sdk';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { bootPlugin } from '../backend/testing/app.test-utils';
import { fakeDevice } from '../backend/testing/devices.fixture';
import { FakeZ2m } from '../backend/testing/fake-z2m.test-utils';
import { pause } from '../backend/testing/rig.test-utils';
import { SHELLY_EXPOSES } from '../backend/testing/shelly.fixture';

const SHELLY = '0x00158d0001111111';
const OTHER = '0x00158d0002222222';

describe('what the Shelly plugin relies on', () => {
  let app: INestApplication;
  let z2m: FakeZ2m;
  let provider: DeviceProvider;
  let bridgeId: number;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const booted = await bootPlugin((registered) => {
      provider = registered;
      return { setReady: () => undefined, changed: () => undefined, unregister: () => undefined };
    });
    app = booted.app;
    z2m = new FakeZ2m(booted.broker);
    z2m.online();
    const body = { name: 'Barn', mqttServerId: 1, baseTopic: 'zigbee2mqtt' };
    bridgeId = (await http().post('/zigbee2mqtt/bridges').send(body).expect(201)).body.id;
    await pause();
    // The first request loads all of the HTTP server.
  }, 120_000);
  afterAll(async () => {
    await app.close();
    z2m.close();
  });

  it('the connections, with where they are', async () => {
    const { body } = await http().get('/zigbee2mqtt/bridges').expect(200);
    expect(body).toEqual([
      expect.objectContaining({
        id: bridgeId,
        name: 'Barn',
        baseTopic: 'zigbee2mqtt',
        mqttServerName: 'Workshop',
        status: 'online',
      }),
    ]);
  });

  it('pairing: open it, see who joins and how far that is, close it', async () => {
    const pairing = `/zigbee2mqtt/bridges/${bridgeId}/pairing`;
    const started = await http().post(`${pairing}/start`).expect(201);
    expect(started.body).toEqual({ since: expect.any(Number) });
    const since = String(started.body.since);
    const look = async () => (await http().get(pairing).query({ since }).expect(200)).body;
    const interview = (status: string) =>
      z2m.send('bridge/event', { type: 'device_interview', data: { ieee_address: OTHER, status } });
    const statuses: string[] = [];
    const see = async () => {
      await pause();
      statuses.push((await look()).devices.find(({ deviceId }: { deviceId: string }) => deviceId === OTHER).status);
    };

    z2m.send('bridge/event', { type: 'device_joined', data: { ieee_address: OTHER, friendly_name: OTHER } });
    await see();
    interview('started');
    await see();
    interview('failed');
    await see();
    interview('successful');
    await see();
    expect(statuses).toEqual(['joined', 'interviewing', 'failed', 'ready']);

    const model = 'S4SW-001P8EU';
    z2m.join(SHELLY, fakeDevice(SHELLY, SHELLY, SHELLY_EXPOSES[model], { model, vendor: 'Shelly' }));
    await pause();
    const state = await look();
    expect(state).toMatchObject({ open: true, remainingSeconds: expect.any(Number) });
    expect(state.devices).toContainEqual(
      expect.objectContaining({ deviceId: SHELLY, name: SHELLY, status: 'ready', manufacturer: 'Shelly', model }),
    );

    await http().post(`${pairing}/stop`).expect(201);
    await pause();
    expect(await look()).toMatchObject({ open: false });
  });

  it('the parts and states of a Shelly', async () => {
    const [part] = (await provider.describe(SHELLY))?.parts ?? [];
    expect(part.key).toBe('main');
    expect(part.states.map(({ key }) => key)).toEqual(expect.arrayContaining(['on', 'power', 'energy', 'ip_address']));
    expect(part.actions.map(({ key }) => key)).toEqual(expect.arrayContaining(['on', 'off', 'toggle']));
  });

  it('a failed interview', async () => {
    z2m.devices[0].interview_state = 'FAILED';
    z2m.list();
    await pause();
    const device = await provider.describe(SHELLY);
    expect(device?.attention?.map(({ key }) => key)).toContain('interview_failed');
  });

  it('where a device is, and that Zigbee2MQTT forgets it by force', async () => {
    const path = `/zigbee2mqtt/devices/${SHELLY}`;
    expect((await http().get(path).expect(200)).body).toMatchObject({ bridgeId });
    await http().post(`${path}/force-remove`).expect(201);
    await pause();
    await http().get(path).expect(404);
  });
});
