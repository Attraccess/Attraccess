// Bluetooth commissioning end to end (ATT-1008): the real sidecar and matter.js controller, the plugin in a Nest host,
// and a factory-new virtual Wi-Fi light that is reachable over Bluetooth only. The GATT bytes travel through the
// plugin's carriers: a fake Attractap reader (the SDK's fake BLE host) or a "browser" that answers the relay over the
// plugin's HTTP routes, as the page does. BTP, PASE and the Wi-Fi setup run in the sidecar.
import { MATTER_BLE, encodeGattValue, decodeGattValue } from '@attraccess/matter-contract';
import { createFakeBleHost, type FakeBleHost } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import type { Subscription } from 'rxjs';
import { freeUdpPort } from '../../../matter-sidecar/src/testing/ports';
import {
  startVirtualBleDevice,
  type VirtualBleDevice,
} from '../../../matter-sidecar/src/testing/virtual-ble-device.test-utils';
import { MatterBleService } from '../backend/ble/service';
import {
  Cleanup,
  COMMISSIONER,
  everythingStored,
  loopbackMdns,
  reachable,
  settle,
  startSession,
  TEST_PAA,
  until,
  type Json,
  type Stack,
} from './commissioning.test-utils';
import { PLUGIN_ID } from './host.test-utils';

const READER_ID = 1;
const ADDRESS = 'AA:BB:CC:00:10:08';
const WIFI = { ssid: 'Makerspace', passphrase: 'correct horse battery' };
const COMMANDER = { 'x-test-permissions': 'matter.devices.read,matter.devices.command-direct' };
/**
 * BTP's acknowledgement timeout (Matter Core § 4.19.4.3). Only a carrier that stalls a GATT operation this long breaks
 * the session; anything faster is a loaded CI runner, not a bug, so timings are logged and only bounded by this.
 */
const BTP_ACK_TIMEOUT_MS = 15_000;

/** Prints a timing for the CI log; no assertion depends on wall-clock speed below BTP's own timeout. */
function report(label: string, ms: number): void {
  process.stdout.write(`[ble acceptance] ${label}: ${ms} ms\n`);
}

/** Puts the device in range of the fake reader: its advertisement, C1/C3 and C2 indications go over the reader. */
function inRangeOfReader(fake: FakeBleHost, device: VirtualBleDevice, hold?: Promise<void>): void {
  let writes = 0;
  let linked = false;
  fake.addPeripheral({
    readerId: READER_ID,
    address: ADDRESS,
    addressType: 'public',
    advertisement: {
      rssi: -48,
      serviceData: [{ uuid: 'fff6', data: device.gatt.serviceData() as Uint8Array }],
    },
    characteristics: {
      [MATTER_BLE.c1]: {
        onWrite: async (value) => {
          // The fake reader connects without asking the peripheral; the device sees the link with the first write.
          if (!linked) device.gatt.connect(247);
          linked = true;
          // Past the BTP handshake, a held link keeps the session in PASE.
          if (++writes >= 3) await hold;
          await device.gatt.write(value);
        },
      },
      [MATTER_BLE.c2]: {},
      [MATTER_BLE.c3]: { onRead: () => device.gatt.read() },
    },
  });
  device.gatt.onIndication((value) => fake.notify(ADDRESS, MATTER_BLE.c2, value));
  device.gatt.onLinkLost(() => {
    linked = false;
    void fake.disconnect(ADDRESS);
  });
}

/** A test "browser": answers the relay's GATT requests over the plugin routes and drives the device's GATT server. */
function browserFor(stack: Stack, relayId: string, device: VirtualBleDevice, options: { loseOnWrite?: boolean } = {}) {
  const base = `/api/matter/commissioning/bluetooth/relays/${relayId}`;
  const post = (path: string, body?: Json) => stack.api().post(`${base}/${path}`).set(COMMISSIONER).send(body);
  let queue = Promise.resolve();
  let subscription: Subscription | undefined;
  const timings: number[] = [];
  const answer = async (id: number, run: () => Promise<Json>) => {
    try {
      const fields = await run();
      await post('answers', { type: 'result', id, ...fields }).expect(204);
    } catch {
      await post('answers', { type: 'failed', id, reason: 'gatt_failed' });
    }
  };
  return {
    timings,
    async start() {
      device.gatt.onIndication((value) => {
        queue = queue.then(() =>
          post('answers', { type: 'indication', value: encodeGattValue(value) }).then(() => undefined),
        );
      });
      // The page receives the downstream over the live-updates topic; the test subscribes to the same source.
      const { topic } = stack.host.app.get(MatterBleService).downstream(relayId);
      subscription = topic.subscribe((message) => {
        if (message.type === 'hello')
          queue = queue.then(() =>
            post('ready')
              .expect(204)
              .then(() => undefined),
          );
        if (message.type !== 'request') return;
        const { id, request } = message;
        const started = Date.now();
        queue = queue.then(async () => {
          if (request.op === 'connect') await answer(id, async () => (device.gatt.connect(247), { mtu: 247 }));
          if (request.op === 'write' && options.loseOnWrite) {
            // The device went out of range: the tab reports the link lost instead of answering.
            await post('answers', { type: 'lost', reason: 'disconnected' }).expect(204);
          } else if (request.op === 'write') {
            await answer(id, async () => (await device.gatt.write(decodeGattValue(request.value)), {}));
          }
          if (request.op === 'read') await answer(id, async () => ({ value: encodeGattValue(device.gatt.read()) }));
          if (request.op === 'disconnect') await answer(id, async () => (await device.gatt.disconnect(), {}));
          timings.push(Date.now() - started);
        });
      });
    },
    stop: () => subscription?.unsubscribe(),
  };
}

const readerStart = (device: VirtualBleDevice, wifi = WIFI) => ({
  bluetooth: {
    carrier: 'reader',
    readerId: READER_ID,
    device: { address: ADDRESS, addressType: 'public', discriminator: device.discriminator },
    wifi,
  },
});

describe('Bluetooth commissioning through the plugin', () => {
  jest.setTimeout(240_000);
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  beforeAll(() => mdns.start());
  afterAll(() => mdns.stop());
  afterEach(() => cleanup.all());

  async function setUp({ hold, ...options }: { concurrent?: boolean; hold?: Promise<void> } = {}) {
    const device = await startVirtualBleDevice({
      storageDir: cleanup.tmp(),
      port: await freeUdpPort(),
      wifi: WIFI,
      ...options,
    });
    cleanup.add(() => device.stop());
    const fake = createFakeBleHost();
    fake.addReader({ readerId: READER_ID, name: 'Workshop door', allowPluginBle: true });
    inRangeOfReader(fake, device, hold);
    const stack = await cleanup.stack({ tuning: TEST_PAA }, { ble: fake.contextFor(PLUGIN_ID) });
    return { device, fake, stack };
  }

  it('commissions a factory-new Wi-Fi device through a reader, and the device then switches over IP', async () => {
    const { device, fake, stack } = await setUp();
    const readers = await stack.api().get('/api/matter/commissioning/bluetooth/readers').set(COMMISSIONER).expect(200);
    expect(readers.body).toMatchObject({ available: true, readers: [{ readerId: READER_ID }] });
    const scan = await stack
      .api()
      .post('/api/matter/commissioning/bluetooth/scan')
      .set(COMMISSIONER)
      .send({ readerId: READER_ID });
    expect(scan.status).toBe(200);
    expect(scan.body.devices).toEqual([
      expect.objectContaining({ address: ADDRESS, discriminator: device.discriminator, vendorId: 0xfff1 }),
    ]);

    const startedAt = Date.now();
    const started = await startSession(stack, device.codes.manual11, COMMISSIONER, readerStart(device));
    expect(started.status).toBe(201);
    const session = await settle(stack, started.body.id);
    const totalMs = Date.now() - startedAt;
    expect(session).toMatchObject({ state: 'succeeded' });
    expect(device.joinedWifi()).toBe(true);
    // The transient reader endpoint and its session are gone once the attempt ended.
    await until(() => fake.openSessions().length === 0, 10_000, 'the reader session to close');
    expect(await fake.contextFor(PLUGIN_ID).listEndpoints()).toEqual([]);
    report('reader commissioning, start to success', totalMs);

    const detail = await reachable(stack, session.nodeId);
    const { endpointId } = detail.endpoints.find((entry: Json) =>
      entry.profiles.some((profile: Json) => profile.key === 'onOff'),
    );
    await stack
      .api()
      .post(`/api/matter/nodes/${session.nodeId}/endpoints/${endpointId}/commands`)
      .set(COMMANDER)
      .send({ commandId: randomUUID(), profileKey: 'onOff', command: 'on', confirm: true })
      .expect(200);
    await until(() => device.onOff(), 30_000, 'the light to switch on');

    const everything = await everythingStored(stack);
    for (const secret of [WIFI.passphrase, WIFI.ssid, device.codes.manual11, device.codes.qr]) {
      expect(everything).not.toContain(secret);
    }
  });

  it('fails with wifi_failed when the device cannot join with the given passphrase, and deletes the endpoint', async () => {
    const { device, fake, stack } = await setUp({ concurrent: true });
    const started = await startSession(
      stack,
      device.codes.manual11,
      COMMISSIONER,
      readerStart(device, { ssid: WIFI.ssid, passphrase: 'wrong passphrase' }),
    );
    expect(started.status).toBe(201);
    const session = await settle(stack, started.body.id);
    expect(session).toMatchObject({ state: 'failed', failure: { code: 'wifi_failed' } });
    expect(device.joinedWifi()).toBe(false);
    await until(() => fake.openSessions().length === 0, 10_000, 'the reader session to close');
    expect(await fake.contextFor(PLUGIN_ID).listEndpoints()).toEqual([]);
    expect(await everythingStored(stack)).not.toContain('wrong passphrase');
  });

  it('ends as interrupted when the sidecar stops mid-session, deletes the reader endpoint, and never resumes', async () => {
    const { device, fake, stack } = await setUp({ hold: new Promise<void>(() => undefined) });
    const started = await startSession(stack, device.codes.manual11, COMMISSIONER, readerStart(device));
    expect(started.status).toBe(201);
    await until(() => fake.openSessions().length === 1, 15_000, 'the reader session');

    await stack.stopSidecar();
    const session = await settle(stack, started.body.id);
    expect(session).toMatchObject({ state: 'interrupted', failure: { code: 'interrupted' }, nodeId: null });
    await until(() => fake.openSessions().length === 0, 10_000, 'the reader session to close');
    expect(await fake.contextFor(PLUGIN_ID).listEndpoints()).toEqual([]);
    expect(device.fabricIds()).toEqual([]);
  });

  it('refuses a device whose advertised discriminator does not fit the code with wrong_device', async () => {
    const { device, stack } = await setUp();
    const other = (device.discriminator + 0x100) & 0xfff;
    const body = readerStart(device);
    body.bluetooth.device.discriminator = other;
    const started = await startSession(stack, device.codes.manual21, COMMISSIONER, body);
    expect(started.status).toBe(201);
    const session = await settle(stack, started.body.id);
    expect(session).toMatchObject({ state: 'failed', failure: { code: 'wrong_device' } });
  });

  it('commissions through the browser relay, answering over the plugin routes', async () => {
    const { device, stack } = await setUp();
    const startedAt = Date.now();
    const started = await startSession(stack, device.codes.qr, COMMISSIONER, {
      bluetooth: { carrier: 'browser', device: { discriminator: device.discriminator }, wifi: WIFI },
    });
    expect(started.status).toBe(201);
    const relayId = started.body.bluetooth.relayId as string;
    expect(relayId).toMatch(/^[0-9a-f-]{36}$/);
    // Another user cannot answer this relay.
    await stack
      .api()
      .post(`/api/matter/commissioning/bluetooth/relays/${relayId}/ready`)
      .set({ ...COMMISSIONER, 'x-test-user': '8' })
      .send()
      .expect(403);
    await stack
      .api()
      .post(`/api/matter/commissioning/bluetooth/relays/${relayId}/heartbeat`)
      .set({ ...COMMISSIONER, 'x-test-user': '8' })
      .send()
      .expect(403);
    const browser = browserFor(stack, relayId, device);
    await browser.start();
    const session = await settle(stack, started.body.id);
    browser.stop();
    expect(session).toMatchObject({ state: 'succeeded' });
    // Every GATT request crossed the relay (sidecar → plugin → "browser" → plugin → sidecar) without stalling.
    expect(browser.timings.length).toBeGreaterThan(10);
    const slowest = Math.max(...browser.timings);
    report('browser relay, slowest GATT round trip', slowest);
    report('browser relay commissioning, start to success', Date.now() - startedAt);
    expect(slowest).toBeLessThan(BTP_ACK_TIMEOUT_MS);
    expect(device.joinedWifi()).toBe(true);
  });

  it('ends with ble_disconnected when the browser loses the device before the network step', async () => {
    const { device, stack } = await setUp();
    const started = await startSession(stack, device.codes.qr, COMMISSIONER, {
      bluetooth: { carrier: 'browser', device: { discriminator: device.discriminator }, wifi: WIFI },
    });
    expect(started.status).toBe(201);
    const browser = browserFor(stack, started.body.bluetooth.relayId, device, { loseOnWrite: true });
    await browser.start();
    const session = await settle(stack, started.body.id);
    browser.stop();
    expect(session).toMatchObject({
      state: 'failed',
      failure: { code: 'ble_disconnected', carrierReason: 'disconnected' },
    });
    expect(device.fabricIds()).toEqual([]);
    // The relay is gone with the session: a late answer finds nothing.
    await stack
      .api()
      .post(`/api/matter/commissioning/bluetooth/relays/${started.body.bluetooth.relayId}/heartbeat`)
      .set(COMMISSIONER)
      .send()
      .expect(404);
  });
});
