// The companion endpoint through the real gateway, adapter and sockets. Only the device store is a fake.
import { INestApplication } from '@nestjs/common';
import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../settings/server-settings';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { AddressInfo } from 'net';
import { WebSocket } from 'ws';
import { createWsAdapter } from '../common/text-frame-ws-adapter';
import { CompanionAuthHandler } from './companion-auth.handler';
import { CompanionConnectionLimits } from './companion-connection-limits';
import { CompanionDeviceManagementService } from './companion-device-management.service';
import { COMPANION_DEVICE_STORE } from './companion-device.port';
import { CompanionGatewayService } from './companion-gateway.service';
import { CompanionGateway } from './companion.gateway';
import { CompanionService } from './companion.service';
import { CompanionIpadLocks } from './ipad-locks.service';
import { PinEventsService } from './pin/pin-events.service';
import { PinPhotoSettingsService } from './pin/pin-photo-settings.service';
import { PinPhotosService } from './pin/pin-photos.service';
import { FakeCompanionDeviceStore } from './fake-companion-device.store';

// Real hashes, but cheap ones: these tests are about the connections, also on a busy machine.
jest.mock('bcrypt', () => {
  const actual = jest.requireActual<typeof bcrypt>('bcrypt');
  return { ...actual, genSalt: jest.fn(() => actual.genSalt(4)) };
});

type Message = { event: string; data: { id?: number; token?: string } };

/** A companion app without its reconnect. */
class Client {
  readonly messages: Message[] = [];
  readonly socket: WebSocket;
  readonly opened: Promise<number>;
  readonly closed: Promise<number>;

  constructor(url: string, headers: Record<string, string> = {}) {
    this.socket = new WebSocket(url, { headers });
    this.socket.on('message', (raw) => this.messages.push(JSON.parse(raw.toString())));
    this.closed = new Promise((resolve) => this.socket.on('close', resolve));
    // 101 once open, otherwise the status of the refusal.
    this.opened = new Promise((resolve, reject) => {
      // Without effect once it has opened or was refused.
      this.socket.on('error', reject);
      this.socket.on('open', () => resolve(101));
      this.socket.on('unexpected-response', (_request, response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
        this.socket.terminate();
      });
    });
  }

  send(event: string, data: unknown = {}): void {
    this.socket.send(JSON.stringify({ event, data }));
  }

  received(event: string): Message[] {
    return this.messages.filter((message) => message.event === event);
  }

  async next(event: string): Promise<Message> {
    await until(() => this.received(event).length > 0);
    return this.received(event)[0];
  }
}

async function until(done: () => boolean): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const PIN_PHOTOS = { allowed: true, recorded: true, chosen: null, notice: true };

describe('companion connections through the real gateway', () => {
  jest.setTimeout(30_000);
  let app: INestApplication;
  let url: string;
  let store: FakeCompanionDeviceStore;
  let limits: CompanionConnectionLimits;
  let gatewayService: CompanionGatewayService;
  let service: CompanionService;
  let clients: Client[];

  beforeEach(async () => {
    clients = [];
    // Every test client gets its address from X-Forwarded-For.
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, trustProxy: '1' });
    store = new FakeCompanionDeviceStore();
    const module = await Test.createTestingModule({
      providers: [
        CompanionGateway,
        CompanionAuthHandler,
        CompanionGatewayService,
        CompanionIpadLocks,
        CompanionService,
        CompanionConnectionLimits,
        CompanionDeviceManagementService,
        { provide: COMPANION_DEVICE_STORE, useValue: store },
        // What they do is in pin/*.integration.spec.ts.
        { provide: PinEventsService, useValue: {} },
        { provide: PinPhotosService, useValue: {} },
        {
          provide: PinPhotoSettingsService,
          useValue: { forApp: async () => PIN_PHOTOS, catchUp: async () => undefined },
        },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.useWebSocketAdapter(createWsAdapter(app));
    await app.listen(0, '127.0.0.1');
    url = `ws://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/companion/websocket`;
    limits = app.get(CompanionConnectionLimits);
    gatewayService = app.get(CompanionGatewayService);
    service = app.get(CompanionService);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    clients.forEach((client) => client.socket.terminate());
    await app.close();
  });

  function connect(address = '10.0.0.1', headers: Record<string, string> = {}): Client {
    const client = new Client(url, { 'x-forwarded-for': address, ...headers });
    clients.push(client);
    return client;
  }

  async function connected(address?: string): Promise<Client> {
    const client = connect(address);
    expect(await client.opened).toBe(101);
    return client;
  }

  async function openMany(count: number, address?: (index: number) => string): Promise<Client[]> {
    const many = Array.from({ length: count }, (_, i) => connect(address?.(i)));
    expect(new Set(await Promise.all(many.map((client) => client.opened)))).toEqual(new Set([101]));
    return many;
  }

  describe('an iPad', () => {
    it('registers as one, answers commands and is offered no update', async () => {
      jest.spyOn(service, 'getManifest').mockReturnValue({
        version: '99.0.0',
        buildId: 'abc',
        platforms: [{ platform: 'ipados', arch: 'arm64', filename: 'companion.ipa' }],
      } as never);
      const client = await connected();
      client.send('COMPANION_REGISTER', { platform: 'ipados' });
      const { data } = await client.next('COMPANION_REGISTER_RESPONSE');
      expect((await store.findDevice(data.id as number))?.platform).toBe('ipados');
      client.send('COMPANION_AUTHENTICATE', { ...data, platform: 'ipados', arch: 'arm64', appVersion: '1.0.0' });
      const welcome = await client.next('COMPANION_AUTHENTICATED');
      expect(welcome.data).toMatchObject({ locked: false, commandId: expect.any(String) });

      const outcome = app.get(CompanionIpadLocks).command(data.id as number, true);
      const { commandId } = (await client.next('COMPANION_LOCK_PC')).data as { commandId?: string };
      client.send('COMPANION_COMMAND_RESULT', { commandId, result: 'nonsense' });
      client.send('COMPANION_COMMAND_RESULT', { commandId, result: 'locked' });
      expect(await outcome).toMatchObject({ outcome: 'confirmed' });
      expect(client.received('COMPANION_UPDATE_AVAILABLE')).toEqual([]);
    });

    it('says when it signs in whether the app can lock it', async () => {
      const { device, token } = await service.createDevice(undefined, 'ipados');
      const client = await connected();
      client.send('COMPANION_AUTHENTICATE', { id: device.id, token, platform: 'ipados', canLock: false });
      await client.next('COMPANION_AUTHENTICATED');
      expect((await store.findDevice(device.id))?.canLock).toBe(false);
    });

    it('stays one when it signs in without saying so', async () => {
      const { device, token } = await service.createDevice(undefined, 'ipados');
      const client = await connected();
      client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
      expect((await client.next('COMPANION_AUTHENTICATED')).data).toHaveProperty('commandId');
    });

    it('cannot answer before it signed in', async () => {
      const answered = jest.spyOn(app.get(CompanionIpadLocks), 'answered');
      const client = await connected();
      client.send('COMPANION_COMMAND_RESULT', { commandId: 'x', result: 'locked' });
      client.send('COMPANION_AUTHENTICATE', { id: 99, token: 'wrong' });
      await client.next('COMPANION_UNAUTHORIZED');
      expect(answered).not.toHaveBeenCalled();
    });
  });

  it('sends a PC what it always got: no command ID, and nobody waits for an answer', async () => {
    const { device, token } = await service.createDevice();
    const client = await connected();
    client.send('COMPANION_AUTHENTICATE', { id: device.id, token, platform: 'win32' });
    expect((await client.next('COMPANION_AUTHENTICATED')).data).toEqual({
      deviceId: device.id,
      name: device.name,
      resources: [],
      locked: false,
      autoLogoffSeconds: 30,
      pinEvents: true,
    });
    expect(await gatewayService.sendLockCommand(device.id)).toBe(true);
    expect((await client.next('COMPANION_LOCK_PC')).data).toEqual({});
  });

  it('registers a new PC, which then signs in on the same socket', async () => {
    const client = await connected();
    client.send('COMPANION_REGISTER');
    const { data } = await client.next('COMPANION_REGISTER_RESPONSE');
    client.send('COMPANION_AUTHENTICATE', { ...data, platform: 'linux', arch: 'x64', appVersion: '2.0.3' });
    await client.next('COMPANION_AUTHENTICATED');
    expect([...gatewayService.sockets.keys()]).toEqual([
      expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
    ]);
    expect(store.devices.size).toBe(1);
    expect(limits.unauthenticatedCount).toBe(0);
  });

  it('creates one device for 100 registrations sent at once', async () => {
    const client = await connected();
    for (let i = 0; i < 100; i++) client.send('COMPANION_REGISTER');
    await client.next('COMPANION_REGISTER_RESPONSE');
    client.send('COMPANION_AUTHENTICATE');
    await client.next('COMPANION_UNAUTHORIZED');
    expect(store.devices.size).toBe(1);
  });

  it('creates at most one device for 200 registrations sent at once', async () => {
    const client = await connected();
    for (let i = 0; i < 200; i++) client.send('COMPANION_REGISTER');
    expect(await client.closed).toBe(1008);
    // Hashing takes turns: whatever the closed socket started is over after this.
    await service.createDevice();
    await service.createDevice();
    expect(store.devices.size).toBeLessThanOrEqual(3);
  });

  it('closes a message in too many pieces', async () => {
    const client = await connected();
    for (let i = 0; i < 17; i++) client.socket.send('x', { fin: false });
    expect(await client.closed).toBe(1008);
    expect(app.get(CompanionGateway).server.options.maxBufferedChunks).toBe(256);
  });

  it('creates one device for 200 registrations and closes with 1008', async () => {
    const client = await connected();
    client.send('COMPANION_REGISTER');
    await client.next('COMPANION_REGISTER_RESPONSE');
    for (let i = 0; i < 199; i++) client.send('COMPANION_REGISTER');
    expect(await client.closed).toBe(1008);
    expect(store.devices.size).toBe(1);
  });

  it.each([{}, null, undefined, { id: 1 }, { token: 'x' }])(
    'refuses a sign-in with %j once and creates nothing',
    async (data) => {
      const compare = jest.spyOn(service, 'verifyToken');
      const client = await connected();
      client.socket.send(JSON.stringify({ event: 'COMPANION_AUTHENTICATE', data }));
      await client.next('COMPANION_UNAUTHORIZED');
      client.send('COMPANION_AUTHENTICATE');
      client.send('COMPANION_AUTHENTICATE', { id: 1, token: 'x' });
      // The reply to a registration comes after any reply to the messages before it.
      client.send('COMPANION_REGISTER');
      await client.next('COMPANION_REGISTER_RESPONSE');
      expect(client.received('COMPANION_UNAUTHORIZED')).toHaveLength(1);
      expect(compare).not.toHaveBeenCalled();
      expect(store.devices.size).toBe(1);
    },
  );

  it('checks no second token after a wrong one', async () => {
    const { device, token } = await service.createDevice();
    const verify = jest.spyOn(service, 'verifyToken');
    const client = await connected();
    client.send('COMPANION_AUTHENTICATE', { id: device.id, token: 'wrong' });
    await client.next('COMPANION_UNAUTHORIZED');
    client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
    client.send('COMPANION_REGISTER');
    await client.next('COMPANION_REGISTER_RESPONSE');
    expect(verify).toHaveBeenCalledTimes(1);
    expect(client.received('COMPANION_AUTHENTICATED')).toHaveLength(0);
  });

  it('ends the connection of a deleted PC and takes its token no more', async () => {
    const { device, token } = await service.createDevice();
    const client = await connected();
    client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
    await client.next('COMPANION_AUTHENTICATED');

    await app.get(CompanionDeviceManagementService).remove(device.id);
    await client.closed;
    await until(() => !gatewayService.isConnected(device.id));

    const again = await connected();
    again.send('COMPANION_AUTHENTICATE', { id: device.id, token });
    await again.next('COMPANION_UNAUTHORIZED');
    expect(gatewayService.isConnected(device.id)).toBe(false);
  });

  it('does not let a PC in that is deleted while its token is checked', async () => {
    const { device, token } = await service.createDevice();
    let finish = (_valid: boolean) => undefined as void;
    const verify = jest
      .spyOn(service, 'verifyToken')
      .mockReturnValue(new Promise<boolean>((resolve) => (finish = resolve)));
    const client = await connected();
    client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
    await until(() => verify.mock.calls.length === 1);

    await app.get(CompanionDeviceManagementService).remove(device.id);
    finish(true);

    await client.closed;
    expect(client.received('COMPANION_AUTHENTICATED')).toHaveLength(0);
    expect(client.received('COMPANION_UNAUTHORIZED')).toHaveLength(1);
    await until(() => !gatewayService.isConnected(device.id));
  });

  it.each([true, false])(
    'disconnects a PC that signs in while it is being deleted (succeeds: %s)',
    async (succeeds) => {
      const { device, token } = await service.createDevice();
      const deleteDevice = store.deleteDevice.bind(store);
      let finish = () => undefined as void;
      const held = new Promise<void>((resolve) => (finish = resolve));
      const deletion = jest.spyOn(store, 'deleteDevice').mockImplementation(async (id) => {
        await held;
        await deleteDevice(id);
        // The connection to the database may drop after the deletion was committed.
        if (!succeeds) throw new Error('database down');
      });
      const removed = app.get(CompanionDeviceManagementService).remove(device.id);
      const settled = Promise.allSettled([removed]);
      await until(() => deletion.mock.calls.length === 1);
      const client = await connected();
      client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
      await client.next('COMPANION_AUTHENTICATED');

      finish();
      expect((await settled)[0].status).toBe(succeeds ? 'fulfilled' : 'rejected');
      await client.closed;
      await until(() => !gatewayService.isConnected(device.id));
    },
  );

  it('does not count a server error as a failed sign-in', async () => {
    const { device, token } = await service.createDevice();
    const client = await connected();
    jest.spyOn(store, 'findDevice').mockRejectedValueOnce(new Error('database down'));
    client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
    await until(() => client.messages.length > 1);
    client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
    await client.next('COMPANION_AUTHENTICATED');
    expect(client.received('COMPANION_UNAUTHORIZED')).toHaveLength(0);
  });

  it('signs a registered PC in when its address has no registrations left', async () => {
    const { device, token } = await service.createDevice();
    const newPcs = await openMany(21);
    for (const client of newPcs) client.send('COMPANION_REGISTER');
    await until(() => store.devices.size === 21);
    const registered = await connected();
    registered.send('COMPANION_AUTHENTICATE', { id: device.id, token });
    await registered.next('COMPANION_AUTHENTICATED');
    expect(store.devices.size).toBe(21);
    expect(newPcs.flatMap((client) => client.received('COMPANION_REGISTER_RESPONSE'))).toHaveLength(20);
    expect(newPcs.flatMap((client) => client.received('COMPANION_UNAUTHORIZED'))).toHaveLength(0);
  });

  it('gives the budget back when a device cannot be stored', async () => {
    jest.spyOn(store, 'registerDevice').mockRejectedValue(new Error('database down'));
    const failing = await openMany(20);
    for (const client of failing) client.send('COMPANION_REGISTER');
    await until(() => failing.every((client) => client.messages.length > 1));
    jest.restoreAllMocks();
    const client = await connected();
    client.send('COMPANION_REGISTER');
    await client.next('COMPANION_REGISTER_RESPONSE');
  });

  it('closes a frame over 16 KiB with 1009 and accepts one of exactly 16 KiB', async () => {
    const small = await connected();
    small.socket.send('x'.repeat(16 * 1024));
    small.send('COMPANION_AUTHENTICATE');
    await small.next('COMPANION_UNAUTHORIZED');
    const large = await connected();
    large.socket.send('x'.repeat(16 * 1024 + 1));
    expect(await large.closed).toBe(1009);
  });

  it.each(['https://example.com', 'null'])('refuses the Origin %s with 403', async (origin) => {
    expect(await connect('10.0.0.1', { origin }).opened).toBe(403);
    expect(gatewayService.sockets.size).toBe(0);
  });

  it('refuses the 51st unauthenticated socket of an address with 503 until one closes', async () => {
    const [first] = await openMany(50);
    expect(await connect().opened).toBe(503);
    await connected('10.0.0.2');
    first.socket.close();
    await first.closed;
    await until(() => limits.unauthenticatedCount === 50);
    await connected();
    expect(await connect().opened).toBe(503);
  });

  it('never lets parallel requests of one address pass the limit together', async () => {
    const statuses = await Promise.all(Array.from({ length: 80 }, () => connect().opened));
    expect(statuses.filter((status) => status === 101)).toHaveLength(50);
    expect(statuses.filter((status) => status === 503)).toHaveLength(30);
  });

  it('refuses the 501st unauthenticated socket with 503', async () => {
    for (let round = 0; round < 10; round++) await openMany(50, () => `10.0.1.${round}`);
    expect(await connect('10.0.2.1').opened).toBe(503);
  });

  it('lets 60 registered PCs behind one address in, and they stay together', async () => {
    const pcs = [];
    for (let i = 0; i < 60; i++) pcs.push(await service.createDevice());

    async function signIn({ device, token }: (typeof pcs)[number]): Promise<Client> {
      for (;;) {
        const client = connect();
        if ((await client.opened) === 101) {
          client.send('COMPANION_AUTHENTICATE', { id: device.id, token });
          await client.next('COMPANION_AUTHENTICATED');
          return client;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }

    const signedIn = await Promise.all(pcs.map(signIn));
    expect(pcs.every(({ device }) => gatewayService.isConnected(device.id))).toBe(true);
    expect(signedIn.every((client) => client.socket.readyState === WebSocket.OPEN)).toBe(true);
    expect(limits.unauthenticatedCount).toBe(0);
  });

  it('closes at message 121 and does not handle it', async () => {
    const client = await connected();
    client.send('COMPANION_REGISTER');
    await client.next('COMPANION_REGISTER_RESPONSE');
    const signals: string[] = [];
    gatewayService.onSignal(({ kind }) => signals.push(kind));
    for (let i = 0; i < 118; i++) client.socket.send('not json');
    client.send('COMPANION_IDLE', { idleSeconds: 60 });
    client.send('COMPANION_IDLE', { idleSeconds: 60 });
    expect(await client.closed).toBe(1008);
    await until(() => signals.includes('disconnected'));
    expect(signals).toEqual(['idle', 'disconnected']);
  });

  it('closes an idle socket with 1008, but not a signed-in one', async () => {
    const realNow = Date.now;
    // Sockets and bcrypt need the event loop.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'queueMicrotask'] });
    try {
      const idle = connect();
      const pc = connect();
      await Promise.all([idle.opened, pc.opened]);
      pc.send('COMPANION_REGISTER');
      const giveUpAt = realNow() + 15_000;
      while (pc.received('COMPANION_REGISTER_RESPONSE').length === 0) {
        if (realNow() > giveUpAt) throw new Error('timed out waiting');
        await new Promise(setImmediate);
      }
      jest.advanceTimersByTime(30_000);
      expect(await idle.closed).toBe(1008);
      expect(pc.socket.readyState).toBe(WebSocket.OPEN);
    } finally {
      jest.useRealTimers();
    }
  });

  it('creates no device for sockets that closed while they waited, and leaves nothing behind', async () => {
    let finishHashing = (_salt: string) => undefined as void;
    const salt = new Promise<string>((resolve) => (finishHashing = resolve));
    const genSalt = bcrypt.genSalt as unknown as jest.Mock;
    genSalt.mockClear();
    genSalt.mockReturnValueOnce(salt).mockReturnValueOnce(salt);

    const waiting = await openMany(10);
    for (const client of waiting) client.send('COMPANION_REGISTER');
    await until(() => genSalt.mock.calls.length === 2);
    waiting.forEach((client) => client.socket.terminate());
    await until(() => gatewayService.sockets.size === 0);
    finishHashing(bcrypt.genSaltSync(4));

    // Its turn comes after the ones that left.
    await service.createDevice();
    expect(genSalt).toHaveBeenCalledTimes(3);
    // The two that were hashing give their registration back when they finish, perhaps after createDevice.
    await until(() => limits.trackedAddresses === 0);
    expect(store.devices.size).toBe(1);
    expect(limits.unauthenticatedCount).toBe(0);
  });
});
