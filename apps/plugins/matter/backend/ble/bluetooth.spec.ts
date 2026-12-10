import { MATTER_BLE, type CarrierReason } from '@attraccess/matter-contract';
import { createFakeBleHost, PluginBleErrorCode, type FakeBleHost } from '@attraccess/plugins-backend-sdk';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { firstValueFrom, take, toArray } from 'rxjs';
import { sidecarSession } from '../testing/commissioning-session.test-utils';
import { ADMIN, createMatterHarness, type MatterHarness } from '../testing/matter-harness.test-utils';
import type { BleChannelFactory } from './channel';
import type { GattCarrier } from './carrier';
import { MatterBluetoothController } from './controller';
import { RELAY_HEARTBEAT_GRACE_MS, RELAY_HEARTBEAT_MS, type RelayDownstream } from './browser-relay';
import { MATTER_BLE_PROFILE, matterDeviceOf, parseCommissionableServiceData } from './service-data';

const CODE = '34970112332';
const DEVICE = 'C0:FF:EE:00:00:01';
const SSID = 'Workshop-IoT';
const PASSPHRASE = 'correct horse battery staple';
const OTHER_USER = 99;

/** FFF6 service data: opcode 0, discriminator 0xF00 (12 bits, LE), vendor 0xFFF1, product 0x8000. */
const serviceData = (discriminator = 0xf00) =>
  Uint8Array.of(0x00, discriminator & 0xff, (discriminator >> 8) & 0x0f, 0xf1, 0xff, 0x00, 0x80, 0x00);

/** The sidecar's BLE seam, in process: records the carrier it got and drives it like `BtpChannel` would. */
class FakeSidecarSeam {
  readonly carriers = new Map<string, GattCarrier>();
  readonly closed: string[] = [];
  readonly lost: Array<{ sessionId: string; reason: CarrierReason }> = [];

  readonly factory: BleChannelFactory = ({ sessionId, carrier, onEnded }) => ({
    open: async () => {
      this.carriers.set(sessionId, carrier);
      carrier.onLost((reason) => {
        this.lost.push({ sessionId, reason });
        onEnded();
      });
    },
    close: () => void this.closed.push(sessionId),
  });

  carrier(sessionId: string): GattCarrier {
    const carrier = this.carriers.get(sessionId);
    if (!carrier) throw new Error(`no carrier attached for ${sessionId}`);
    return carrier;
  }
}

const flush = async () => {
  for (let index = 0; index < 10; index++) await Promise.resolve();
};

describe('Matter Bluetooth commissioning in the plugin (ATT-1008)', () => {
  let host: FakeBleHost;
  let seam: FakeSidecarSeam;
  let h: MatterHarness;
  let session = sidecarSession();
  const writes: Uint8Array[] = [];

  const startBody = () => h.fake.sent('commissioning.start')[0]?.body as Record<string, unknown>;

  beforeEach(async () => {
    host = createFakeBleHost();
    seam = new FakeSidecarSeam();
    writes.length = 0;
    host.addReader({ readerId: 1, name: 'Workshop', allowPluginBle: true });
    host.addReader({ readerId: 2, name: 'Office', allowPluginBle: true, available: false });
    host.addPeripheral({
      readerId: 1,
      address: DEVICE,
      addressType: 'random',
      advertisement: { rssi: -58, serviceUuids: [], serviceData: [{ uuid: 'fff6', data: serviceData() }] },
      characteristics: {
        [MATTER_BLE.c1]: { onWrite: (value: Uint8Array) => void writes.push(value) },
        [MATTER_BLE.c2]: {},
        [MATTER_BLE.c3]: { value: Uint8Array.of(0x15, 0x18) },
      },
    });
    h = createMatterHarness({ ble: host.contextFor('matter'), bleChannels: seam.factory });
    h.fake.handlers['commissioning.start'] = () => (session = sidecarSession());
    h.fake.handlers['commissioning.get'] = () => session;
    h.fake.handlers['commissioning.cancel'] = () =>
      (session = { ...session, state: 'failed', failure: { code: 'cancelled' } });
  });

  afterEach(async () => {
    await h.close();
  });

  const startReader = (extra: Record<string, unknown> = {}) =>
    h.commissioning.start(
      {
        setupCode: CODE,
        bluetooth: {
          carrier: 'reader',
          readerId: 1,
          device: { address: DEVICE, addressType: 'random', discriminator: 0xf00, vendorId: 0xfff1, productId: 0x8000 },
          wifi: { ssid: SSID, passphrase: PASSPHRASE },
          ...extra,
        },
      },
      ADMIN,
    );

  describe('service data and the profile', () => {
    it('parses the commissionable FFF6 service data and refuses anything else', () => {
      expect(parseCommissionableServiceData(serviceData(0x123))).toEqual({
        discriminator: 0x123,
        vendorId: 0xfff1,
        productId: 0x8000,
      });
      expect(parseCommissionableServiceData(Uint8Array.of(1, 0, 0, 0, 0, 0, 0))).toBeNull();
      expect(parseCommissionableServiceData(Uint8Array.of(0, 1, 2))).toBeNull();
    });

    it('registers the matter-commissioning profile with a service data filter and the BTP bounds', () => {
      expect(MATTER_BLE_PROFILE.advertisement).toEqual({ serviceDataUuids: [MATTER_BLE.serviceUuid] });
      const keys = MATTER_BLE_PROFILE.services[0].characteristics.map((c) => [c.key, c.operations]);
      expect(keys).toEqual([
        ['c1', ['write']],
        ['c2', ['indicate']],
        ['c3', ['read']],
      ]);
      expect(MATTER_BLE_PROFILE.limits?.maxSessionMs).toBeGreaterThanOrEqual(5 * 60_000 + 60_000);
      expect(h.ble.available).toBe(true);
    });
  });

  describe('readers and the scan', () => {
    it('lists only readers open for plugins, unavailable ones as such', async () => {
      const controller = new MatterBluetoothController(h.ble);
      expect(await controller.readers()).toEqual({
        available: true,
        readers: [
          { readerId: 1, name: 'Workshop', available: true },
          { readerId: 2, name: 'Office', available: false },
        ],
      });
    });

    it('finds the device by its FFF6 service data with discriminator, vendor, product and RSSI', async () => {
      const devices = await h.ble.scan(1);
      expect(devices).toEqual([
        {
          address: DEVICE,
          addressType: 'random',
          rssi: -58,
          discriminator: 0xf00,
          vendorId: 0xfff1,
          productId: 0x8000,
        },
      ]);
      expect(host.transcript.find((entry) => entry.op === 'scan')).toMatchObject({ durationMs: 10_000 });
      expect(matterDeviceOf({ ...devices[0], serviceUuids: [], manufacturerData: [], serviceData: [] })).toBeNull();
    });

    it.each([
      ['busy', () => host.failNext('scan', PluginBleErrorCode.READER_BUSY), 'carrier_reader_busy'],
      ['offline', () => host.setReaderAvailable(1, false), 'carrier_reader_offline'],
      ['firmware too old', () => host.setReaderServiceDataSupported(1, false), 'carrier_reader_firmware'],
      ['plugin access off', () => host.setReaderAccess(1, false), 'carrier_reader_access_denied'],
    ])('answers a scan on a reader that is %s with its own cause', async (_label, arrange, code) => {
      await arrange();
      const controller = new MatterBluetoothController(h.ble);
      const failure = await controller.scan({ readerId: 1 }).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ConflictException);
      expect((failure as ConflictException).getResponse()).toMatchObject({ code });
    });
  });

  describe('the reader carrier', () => {
    it('sends the sidecar only the advertisement fields and the Wi-Fi credentials, never the address', async () => {
      await startReader();
      expect(startBody()).toEqual({
        setupCode: CODE,
        bluetooth: {
          carrier: 'reader',
          device: { discriminator: 0xf00, vendorId: 0xfff1, productId: 0x8000 },
          wifi: { ssid: SSID, passphrase: PASSPHRASE },
        },
      });
    });

    it('moves GATT bytes over a transient endpoint and always deletes it at the end', async () => {
      const started = await startReader();
      await flush();
      const ble = host.contextFor('matter');
      expect(await ble.listEndpoints()).toHaveLength(1);
      const carrier = seam.carrier(started.id);
      const indications: number[][] = [];
      carrier.onIndication((segment) => indications.push([...segment]));

      expect(await carrier.connect()).toEqual({ mtu: 247 });
      // Fragments queue in call order; each is a write with response.
      await Promise.all([carrier.write(Uint8Array.of(0x65, 1)), carrier.write(Uint8Array.of(0x05, 2))]);
      expect(writes.map((value) => [...value])).toEqual([
        [0x65, 1],
        [0x05, 2],
      ]);
      host.notify(DEVICE, MATTER_BLE.c2, Uint8Array.of(0x65, 0x6c, 4));
      await host.advance(0);
      await flush();
      expect(indications).toEqual([[0x65, 0x6c, 4]]);
      expect([...(await carrier.read())]).toEqual([0x15, 0x18]);

      await h.commissioning.cancel(started.id, ADMIN.userId);
      await flush();
      expect(await ble.listEndpoints()).toEqual([]);
      expect(host.openSessions()).toEqual([]);
    });

    it.each<[string, (host: FakeBleHost) => Promise<void> | void, CarrierReason]>([
      ['the device disconnects', (fake) => fake.disconnect(DEVICE), 'disconnected'],
      ['plugin access is turned off', (fake) => fake.setReaderAccess(1, false), 'reader_access_denied'],
    ])('loses the carrier with its cause when %s, and deletes the endpoint', async (_label, act, reason) => {
      const started = await startReader();
      await flush();
      await seam.carrier(started.id).connect();
      await act(host);
      await host.advance(0);
      await flush();
      expect(seam.lost).toEqual([{ sessionId: started.id, reason }]);
      expect(await host.contextFor('matter').listEndpoints()).toEqual([]);
    });

    it.each<[string, PluginBleErrorCode, CarrierReason]>([
      ['busy', PluginBleErrorCode.READER_BUSY, 'reader_busy'],
      ['offline', PluginBleErrorCode.READER_OFFLINE, 'reader_offline'],
      ['out of range', PluginBleErrorCode.DEVICE_NOT_FOUND, 'out_of_range'],
      ['unreachable', PluginBleErrorCode.CONNECTION_FAILED, 'out_of_range'],
    ])('reports a reader that is %s as the carrier cause of the first GATT request', async (_label, code, reason) => {
      host.failNext('connect', code);
      const started = await startReader();
      await flush();
      await expect(seam.carrier(started.id).connect()).rejects.toMatchObject({ reason });
      await h.commissioning.cancel(started.id, ADMIN.userId);
      await flush();
      expect(await host.contextFor('matter').listEndpoints()).toEqual([]);
    });

    it('reports another plugin owning the address as an endpoint conflict', async () => {
      const other = host.contextFor('other-plugin');
      other.registerProfile({ ...MATTER_BLE_PROFILE });
      await other.createEndpoint({
        readerId: 1,
        address: DEVICE,
        addressType: 'random',
        profileId: MATTER_BLE_PROFILE.id,
        label: 'Theirs',
      });
      const started = await startReader();
      await flush();
      await expect(seam.carrier(started.id).connect()).rejects.toMatchObject({ reason: 'endpoint_conflict' });
    });
  });

  describe('the browser relay', () => {
    const startBrowser = async () => {
      const started = await h.commissioning.start(
        {
          setupCode: CODE,
          bluetooth: { carrier: 'browser', device: {}, wifi: { ssid: SSID, passphrase: PASSPHRASE } },
        },
        ADMIN,
      );
      const relayId = started.bluetooth?.relayId;
      if (!relayId) throw new Error('no relay id');
      return { started, relayId };
    };

    it('hands out an unguessable relay id bound to the user who started the session', async () => {
      const { relayId } = await startBrowser();
      expect(relayId).toMatch(/^[0-9a-f-]{36}$/);
      expect(() => h.ble.relay(relayId, OTHER_USER)).toThrow(ForbiddenException);
      expect(() => h.ble.ready(relayId, OTHER_USER)).toThrow(ForbiddenException);
      expect(() => h.ble.answer(relayId, OTHER_USER, { type: 'lost', reason: 'browser_gone' })).toThrow(
        ForbiddenException,
      );
      expect(() => h.ble.relay('00000000-0000-4000-8000-000000000000', ADMIN.userId)).toThrow(NotFoundException);
    });

    it('relays GATT requests down the live topic and the answers back up', async () => {
      const { started, relayId } = await startBrowser();
      const downstream = firstValueFrom(h.ble.downstream(relayId).topic.pipe(take(3), toArray()));
      h.ble.ready(relayId, ADMIN.userId);
      await flush();
      const carrier = seam.carrier(started.id);
      const connected = carrier.connect();
      const written = carrier.write(Uint8Array.of(1, 2, 3, 4));
      await flush();
      const [hello, connect, write] = (await downstream) as RelayDownstream[];
      expect(hello).toEqual({ type: 'hello' });
      expect(connect).toEqual({ type: 'request', id: 1, request: { op: 'connect' } });
      expect(write).toEqual({ type: 'request', id: 2, request: { op: 'write', value: 'AQIDBA==' } });
      h.ble.answer(relayId, ADMIN.userId, { type: 'result', id: 1, mtu: 185 });
      h.ble.answer(relayId, ADMIN.userId, { type: 'result', id: 2 });
      await expect(connected).resolves.toEqual({ mtu: 185 });
      await expect(written).resolves.toBeUndefined();
    });

    it('ends the relay when the browser misses its heartbeats (closed tab, refresh, logout)', async () => {
      jest.useFakeTimers();
      try {
        const { started, relayId } = await startBrowser();
        h.ble.ready(relayId, ADMIN.userId);
        await jest.advanceTimersByTimeAsync(RELAY_HEARTBEAT_MS);
        h.ble.heartbeat(relayId, ADMIN.userId);
        expect(seam.lost).toEqual([]);
        await jest.advanceTimersByTimeAsync(RELAY_HEARTBEAT_GRACE_MS + RELAY_HEARTBEAT_MS);
        expect(seam.lost).toEqual([{ sessionId: started.id, reason: 'browser_gone' }]);
        expect(() => h.ble.relay(relayId, ADMIN.userId)).toThrow(NotFoundException);
      } finally {
        jest.useRealTimers();
      }
    });

    it('tells the sidecar browser_gone when the tab never subscribes and stops its heartbeats', async () => {
      jest.useFakeTimers();
      try {
        const { started, relayId } = await startBrowser();
        await jest.advanceTimersByTimeAsync(RELAY_HEARTBEAT_GRACE_MS + RELAY_HEARTBEAT_MS);
        // Before ATT-1008 QA the sidecar got no carrier at all and ended the session on its own timeout (carrier_error).
        await expect(seam.carrier(started.id).connect()).rejects.toMatchObject({ reason: 'browser_gone' });
        expect(h.ble.relay(relayId, ADMIN.userId).lostReason).toBe('browser_gone');
      } finally {
        jest.useRealTimers();
      }
    });

    it('fails a request with the cause the browser reports and ends the relay', async () => {
      const { started, relayId } = await startBrowser();
      h.ble.ready(relayId, ADMIN.userId);
      await flush();
      const connected = seam.carrier(started.id).connect();
      await flush();
      h.ble.answer(relayId, ADMIN.userId, { type: 'failed', id: 1, reason: 'browser_failed' });
      await expect(connected).rejects.toMatchObject({ reason: 'browser_failed' });
      expect(seam.lost).toEqual([{ sessionId: started.id, reason: 'browser_failed' }]);
    });

    it('ends the relay when the session is cancelled', async () => {
      const { started, relayId } = await startBrowser();
      await h.commissioning.cancel(started.id, ADMIN.userId);
      await flush();
      expect(() => h.ble.relay(relayId, ADMIN.userId)).toThrow(NotFoundException);
    });
  });

  describe('the Wi-Fi credentials', () => {
    it('never reach the audit, the logs, the session view or the change events', async () => {
      const events: unknown[] = [];
      const subscription = h.bus.changes.subscribe((change) => events.push(change));
      const started = await startReader();
      const view = await h.commissioning.get(started.id, ADMIN.userId);
      await h.commissioning.cancel(started.id, ADMIN.userId);
      await flush();
      const logger = h.context.logger as unknown as Record<string, jest.Mock>;
      const logged = Object.values(logger).flatMap((mock) => mock.mock.calls);
      const everything = JSON.stringify([h.entries(), logged, started, view, events]);
      expect(everything).not.toContain(PASSPHRASE);
      expect(everything).not.toContain(SSID);
      expect(everything).not.toContain(CODE);
      subscription.unsubscribe();
    });
  });
});
