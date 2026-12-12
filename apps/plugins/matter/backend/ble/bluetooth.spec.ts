import {
  BLE_ATTACH_TIMEOUT_MS,
  BLE_REQUEST_TIMEOUT_MS,
  BTP_CLIENT_WINDOW,
  MATTER_BLE,
  type CarrierReason,
} from '@attraccess/matter-contract';
import {
  createFakeBleHost,
  PluginBleError,
  PluginBleErrorCode,
  type FakeBleHost,
} from '@attraccess/plugins-backend-sdk';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { firstValueFrom, take, toArray } from 'rxjs';
import type { AuthenticatedRequest, PluginBleSession } from '@attraccess/plugins-backend-sdk';
import { relayAnswerSchema } from '../commissioning/schemas';
import { MATTER_OPERATIONS } from '../permissions';
import { sidecarSession } from '../testing/commissioning-session.test-utils';
import { ADMIN, createMatterHarness, type MatterHarness } from '../testing/matter-harness.test-utils';
import type { BleChannelFactory } from './channel';
import type { GattCarrier } from './carrier';
import { ReaderGattCarrier } from './reader-carrier';
import { MatterBluetoothController } from './controller';
import {
  RELAY_HEARTBEAT_CHECK_MS,
  RELAY_HEARTBEAT_GRACE_MS,
  RELAY_REQUEST_TIMEOUT_MS,
  type RelayDownstream,
} from './browser-relay';
import { MatterBleRelayTopics } from './relay-topics';
import { BROWSER_READY_TIMEOUT_MS } from './service';
import {
  MATTER_BLE_NOTIFICATION_QUEUE,
  MATTER_BLE_PROFILE,
  matterDeviceOf,
  parseCommissionableServiceData,
} from './service-data';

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

async function until(condition: () => boolean | Promise<boolean>, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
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

    it('queues more indications than the BTP window the sidecar offers', () => {
      expect(MATTER_BLE_NOTIFICATION_QUEUE).toBeGreaterThan(BTP_CLIENT_WINDOW);
      expect(MATTER_BLE_PROFILE.limits?.maxNotificationQueue).toBe(MATTER_BLE_NOTIFICATION_QUEUE);
    });

    it('times out a silent browser before the sidecar does, so it reports browser_gone', () => {
      expect(RELAY_REQUEST_TIMEOUT_MS).toBeLessThan(BLE_REQUEST_TIMEOUT_MS);
      expect(BROWSER_READY_TIMEOUT_MS).toBeLessThan(BLE_ATTACH_TIMEOUT_MS);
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

    it.each([
      ['a typed transport failure', new PluginBleError(PluginBleErrorCode.READER_BUSY, 'busy'), 'carrier_reader_busy'],
      ['an unknown failure', new Error('boom'), 'carrier_carrier_error'],
    ])('stays available with no readers and the cause when the reader list fails (%s)', async (_label, error, code) => {
      jest.spyOn(h.ble, 'listReaders').mockRejectedValueOnce(error);
      const controller = new MatterBluetoothController(h.ble);
      expect(await controller.readers()).toEqual({ available: true, readers: [], readersError: code });
    });

    it('logs an unknown reader list failure by its name only', async () => {
      jest.spyOn(h.ble, 'listReaders').mockRejectedValueOnce(new TypeError('secret detail'));
      await new MatterBluetoothController(h.ble).readers();
      const warn = h.context.logger.warn as jest.Mock;
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('TypeError'));
      expect(JSON.stringify(warn.mock.calls)).not.toContain('secret detail');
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

    it('subscribes to C2 only after the first write, once: a device ignores an earlier subscription', async () => {
      const order: string[] = [];
      const carrier = new ReaderGattCarrier({
        mtu: 247,
        closed: new Promise(() => undefined),
        write: async () => void order.push('write'),
        subscribe: async () => {
          order.push('subscribe');
          return { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => undefined) }) };
        },
      } as unknown as PluginBleSession);

      await carrier.connect();
      expect(order).toEqual([]);
      await carrier.write(Uint8Array.of(0x65));
      await carrier.write(Uint8Array.of(0x05));
      expect(order).toEqual(['write', 'subscribe', 'write']);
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

    it('deletes a commissioning endpoint a previous run left behind, and the new attempt succeeds', async () => {
      const ble = host.contextFor('matter');
      // A crash between create and delete: the host keeps the endpoint, nothing in this run holds it.
      const leftover = await ble.createEndpoint({
        readerId: 1,
        address: DEVICE,
        addressType: 'random',
        profileId: MATTER_BLE_PROFILE.id,
        label: 'Matter leftover',
      });
      const started = await startReader();
      await flush();
      await expect(seam.carrier(started.id).connect()).resolves.toEqual({ mtu: 247 });
      const endpoints = await ble.listEndpoints();
      expect(endpoints).toHaveLength(1);
      expect(endpoints[0].id).not.toBe(leftover.id);
    });

    it('deletes the endpoint when the sidecar ends the session on its own', async () => {
      const started = await startReader();
      await flush();
      await seam.carrier(started.id).connect();
      // The sidecar fails the session (no cancel from here): the settlement ends it on the next poll.
      session = { ...session, state: 'failed', failure: { code: 'pase_failed' } };
      await until(async () => (await host.contextFor('matter').listEndpoints()).length === 0);
      expect(host.openSessions()).toEqual([]);
      expect(h.commissioning.get(started.id, ADMIN.userId)).toMatchObject({ state: 'failed' });
    });

    it('ends the reader session silently when the sidecar asks for the disconnect', async () => {
      const started = await startReader();
      await flush();
      const carrier = seam.carrier(started.id);
      await carrier.connect();
      await carrier.disconnect();
      await host.advance(0);
      await flush();
      // A requested disconnect is no lost link.
      expect(seam.lost).toEqual([]);
      await expect(carrier.write(Uint8Array.of(1, 0, 0, 0))).rejects.toMatchObject({ reason: 'disconnected' });
    });

    it('deletes the endpoints and closes the reader session when the plugin stops', async () => {
      await startReader();
      await flush();
      expect(host.openSessions()).toHaveLength(1);
      await h.ble.onModuleDestroy();
      expect(await host.contextFor('matter').listEndpoints()).toEqual([]);
      await host.advance(0);
      expect(host.openSessions()).toEqual([]);
    });

    it('deletes the endpoint when the session expires', async () => {
      const expiring = createMatterHarness({
        ble: host.contextFor('matter'),
        bleChannels: seam.factory,
        timing: { maxMs: 50 },
      });
      try {
        expiring.fake.handlers['commissioning.start'] = () => (session = sidecarSession());
        expiring.fake.handlers['commissioning.get'] = () => session;
        expiring.fake.handlers['commissioning.cancel'] = () =>
          (session = { ...session, state: 'failed', failure: { code: 'cancelled' } });
        const started = await expiring.commissioning.start(
          {
            setupCode: CODE,
            bluetooth: {
              carrier: 'reader',
              readerId: 1,
              device: { address: DEVICE, addressType: 'random' },
              wifi: { ssid: SSID, passphrase: PASSPHRASE },
            },
          },
          ADMIN,
        );
        expect(await host.contextFor('matter').listEndpoints()).toHaveLength(1);
        await until(async () => (await host.contextFor('matter').listEndpoints()).length === 0);
        expect(expiring.commissioning.get(started.id, ADMIN.userId)).toMatchObject({ state: 'interrupted' });
      } finally {
        await expiring.close();
      }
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

    it('ends the relay 10 to 15 s after the last heartbeat (closed tab, refresh, logout)', async () => {
      jest.useFakeTimers();
      try {
        const { started, relayId } = await startBrowser();
        h.ble.ready(relayId, ADMIN.userId);
        await jest.advanceTimersByTimeAsync(5_000);
        h.ble.heartbeat(relayId, ADMIN.userId);
        // The tab heartbeats every 5 s: two missed ones are not enough yet.
        await jest.advanceTimersByTimeAsync(10_000);
        expect(seam.lost).toEqual([]);
        await jest.advanceTimersByTimeAsync(5_000);
        expect(seam.lost).toEqual([{ sessionId: started.id, reason: 'browser_gone' }]);
        expect(RELAY_HEARTBEAT_GRACE_MS + RELAY_HEARTBEAT_CHECK_MS).toBeLessThanOrEqual(15_000);
        expect(() => h.ble.relay(relayId, ADMIN.userId)).toThrow(NotFoundException);
      } finally {
        jest.useRealTimers();
      }
    });

    it('tells the sidecar browser_gone when the tab never subscribes and stops its heartbeats', async () => {
      jest.useFakeTimers();
      try {
        const { started, relayId } = await startBrowser();
        await jest.advanceTimersByTimeAsync(RELAY_HEARTBEAT_GRACE_MS + RELAY_HEARTBEAT_CHECK_MS);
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

    it('ends the relay when the session is cancelled, telling the browser to release, without a lost link', async () => {
      const { started, relayId } = await startBrowser();
      const downstream = firstValueFrom(h.ble.downstream(relayId).topic.pipe(toArray()));
      h.ble.ready(relayId, ADMIN.userId);
      await flush();
      expect(seam.carriers.has(started.id)).toBe(true);
      await h.commissioning.cancel(started.id, ADMIN.userId);
      await flush();
      expect(() => h.ble.relay(relayId, ADMIN.userId)).toThrow(NotFoundException);
      expect(await downstream).toEqual([{ type: 'hello' }, { type: 'release' }]);
      expect(seam.lost).toEqual([]);
    });

    it('does not report a disconnect the sidecar asked for as a lost link', async () => {
      const { started, relayId } = await startBrowser();
      h.ble.ready(relayId, ADMIN.userId);
      await flush();
      const carrier = seam.carrier(started.id);
      const disconnected = carrier.disconnect();
      await flush();
      h.ble.answer(relayId, ADMIN.userId, { type: 'result', id: 1 });
      await disconnected;
      expect(seam.lost).toEqual([]);
      expect(h.ble.relay(relayId, ADMIN.userId).lostReason).toBe('disconnected');
    });

    it('ends the relay when the session expires', async () => {
      const expiring = createMatterHarness({
        ble: host.contextFor('matter'),
        bleChannels: seam.factory,
        timing: { maxMs: 50 },
      });
      try {
        expiring.fake.handlers['commissioning.start'] = () => (session = sidecarSession());
        expiring.fake.handlers['commissioning.get'] = () => session;
        expiring.fake.handlers['commissioning.cancel'] = () =>
          (session = { ...session, state: 'failed', failure: { code: 'cancelled' } });
        const started = await expiring.commissioning.start(
          {
            setupCode: CODE,
            bluetooth: { carrier: 'browser', device: {}, wifi: { ssid: SSID, passphrase: PASSPHRASE } },
          },
          ADMIN,
        );
        const relayId = started.bluetooth?.relayId as string;
        await until(async () => expiring.commissioning.get(started.id, ADMIN.userId).state !== 'pending');
        expect(expiring.commissioning.get(started.id, ADMIN.userId)).toMatchObject({ state: 'interrupted' });
        expect(() => expiring.ble.relay(relayId, ADMIN.userId)).toThrow(NotFoundException);
      } finally {
        await expiring.close();
      }
    });

    it('ends every relay when the plugin stops', async () => {
      const { relayId } = await startBrowser();
      const downstream = firstValueFrom(h.ble.downstream(relayId).topic.pipe(toArray()));
      await h.ble.onModuleDestroy();
      expect(await downstream).toEqual([{ type: 'hello' }, { type: 'release' }]);
      expect(() => h.ble.relay(relayId, ADMIN.userId)).toThrow(NotFoundException);
    });

    it('maps a cause the browser does not know to browser_failed, and refuses oversized values', () => {
      expect(relayAnswerSchema.parse({ type: 'lost', reason: 'cosmic_rays' })).toEqual({
        type: 'lost',
        reason: 'browser_failed',
      });
      expect(relayAnswerSchema.parse({ type: 'failed', id: 1, reason: 'disconnected' })).toMatchObject({
        reason: 'disconnected',
      });
      const segment = Buffer.alloc(244).toString('base64');
      expect(relayAnswerSchema.safeParse({ type: 'indication', value: segment }).success).toBe(true);
      // matter.js accepts indications up to 3 bytes over the segment size; the sidecar checks the exact byte count.
      expect(
        relayAnswerSchema.safeParse({ type: 'indication', value: Buffer.alloc(247).toString('base64') }).success,
      ).toBe(true);
      const tooLong = Buffer.alloc(250).toString('base64');
      expect(relayAnswerSchema.safeParse({ type: 'indication', value: tooLong }).success).toBe(false);
      const c3 = Buffer.alloc(512).toString('base64');
      expect(relayAnswerSchema.safeParse({ type: 'result', id: 1, value: c3 }).success).toBe(true);
      const c3TooLong = Buffer.alloc(514).toString('base64');
      expect(relayAnswerSchema.safeParse({ type: 'result', id: 1, value: c3TooLong }).success).toBe(false);
    });

    it("refuses another user's heartbeat on the relay route", async () => {
      const { relayId } = await startBrowser();
      const controller = new MatterBluetoothController(h.ble);
      const as = (id: number) => ({ user: { id } }) as unknown as AuthenticatedRequest;
      expect(() => controller.heartbeat(relayId, as(OTHER_USER))).toThrow(ForbiddenException);
      expect(() => controller.heartbeat(relayId, as(ADMIN.userId))).not.toThrow();
    });

    describe('the relay live topic', () => {
      type Registration = { authorize: (request: { identifier?: string }, user: unknown) => void };
      const authorizer = () => {
        let registration: Registration | undefined;
        const context = {
          ...h.context,
          liveUpdates: {
            register: (definition: Registration) => {
              registration = definition;
              return () => undefined;
            },
          },
        };
        const topics = new MatterBleRelayTopics(context as never, h.ble);
        topics.onModuleInit();
        if (!registration) throw new Error('the relay topic was not registered');
        return registration.authorize;
      };
      const user = (id: number, permissions: readonly string[] = MATTER_OPERATIONS.liveBluetoothRelay) => ({
        id,
        effectivePermissions: new Set(permissions),
      });

      it('admits the owner of the relay', async () => {
        const { relayId } = await startBrowser();
        expect(() => authorizer()({ identifier: relayId }, user(ADMIN.userId))).not.toThrow();
      });

      it('refuses another user, a missing permission and an unknown relay', async () => {
        const { relayId } = await startBrowser();
        const authorize = authorizer();
        expect(() => authorize({ identifier: relayId }, user(OTHER_USER))).toThrow(ForbiddenException);
        expect(() => authorize({ identifier: relayId }, user(ADMIN.userId, []))).toThrow(ForbiddenException);
        expect(() => authorize({ identifier: '00000000-0000-4000-8000-000000000000' }, user(ADMIN.userId))).toThrow(
          NotFoundException,
        );
        expect(() => authorize({ identifier: 'not-a-uuid' }, user(ADMIN.userId))).toThrow(NotFoundException);
      });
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
