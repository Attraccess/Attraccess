import { once } from 'node:events';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import type { IClientOptions, MqttClient } from 'mqtt';

const mockRuntime = {
  restore: jest.fn(async () => undefined),
  start: jest.fn(async (ready?: () => Promise<void>) => ready?.()),
  setConnected: jest.fn(async (_connected: boolean) => undefined),
  publishHeartbeat: jest.fn(async () => undefined),
  publishMeasurements: jest.fn(async () => undefined),
  pollInputs: jest.fn(async () => undefined),
  acknowledgeCredentialRotation: jest.fn(async () => undefined),
  retryCredentialRotationSubscription: jest.fn(async () => undefined),
};
const mockClients: MqttClient[] = [];
jest.mock('mqtt', () => {
  const mqtt = jest.requireActual<typeof import('mqtt')>('mqtt');
  return {
    connect: (url: string, options: IClientOptions) => {
      const client = mqtt.connect(url, options);
      mockClients.push(client);
      return client;
    },
  };
});
jest.mock('./runtime', () => ({
  JsonStateStore: jest.fn(() => ({
    load: jest.fn(async () => ({ credentials: { username: 'permanent', password: 'old-password' } })),
  })),
  WagoRuntime: jest.fn(() => mockRuntime),
}));
jest.mock('./io/adapters', () => ({ Cc100OnboardIoAdapter: jest.fn() }));

const ACCEPTED = 0;
const NOT_AUTHORIZED = 5;

/** The real entrypoint and mqtt.js over real sockets; only the clock is fake (ATT-1900). */
describe('a controller whose login the broker refuses', () => {
  const originalEnv = { ...process.env };
  const sockets = new Set<Socket>();
  /** The CONNECT packets as text: their will and credentials are readable in it. */
  let logins: string[];
  let answer: (login: string, attempt: number) => number;
  let broker: Server;

  const turn = () => new Promise((resolve) => setImmediate(resolve));
  const until = async (check: () => boolean) => {
    for (let turns = 0; turns < 20_000 && !check(); turns++) await turn();
    expect(check()).toBe(true);
  };
  const settle = async () => {
    for (let turns = 0; turns < 200; turns++) await turn();
  };
  /** The next attempt comes after exactly `ms`. */
  const nextLoginAfter = async (ms: number) => {
    const before = logins.length;
    jest.advanceTimersByTime(ms - 1);
    await settle();
    expect(logins).toHaveLength(before);
    jest.advanceTimersByTime(1);
    await until(() => logins.length === before + 1);
    await settle();
  };

  beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    jest.spyOn(process.stderr, 'write').mockReturnValue(true);
    jest.spyOn(process, 'on').mockReturnValue(process);
    logins = [];
    broker = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => undefined).on('close', () => sockets.delete(socket));
      socket.once('data', (packet) => {
        const login = packet.toString('latin1');
        const returnCode = answer(login, logins.push(login));
        socket.write(Buffer.from([0x20, 2, 0, returnCode]));
        if (returnCode) socket.end();
      });
    });
    broker.listen(0, '127.0.0.1');
    await once(broker, 'listening');
    process.env = {
      ...originalEnv,
      WAGO_MQTT_URL: `mqtt://127.0.0.1:${(broker.address() as AddressInfo).port}`,
      WAGO_HARDWARE_PROFILE: 'cc100-751-9301-fw31-digital-v1',
      WAGO_HARDWARE_ID: 'test-device',
      WAGO_PAIRING_CODE: '123456',
      WAGO_ENROLLMENT_SECRET: 'local-secret',
    };
    delete process.env.WAGO_IO_PATHS;
    delete process.env.WAGO_MQTT_USE_ENV_CREDENTIALS;
  });
  afterEach(async () => {
    for (const client of mockClients.splice(0))
      await new Promise<void>((resolve) => client.end(true, {}, () => resolve()));
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => broker.close(() => resolve()));
    jest.useRealTimers();
    jest.restoreAllMocks();
    process.env = originalEnv;
  });

  test('keeps trying, waits longer after every refusal and works again once the broker accepts', async () => {
    answer = (_login, attempt) => (attempt <= 6 || attempt === 8 ? NOT_AUTHORIZED : ACCEPTED);
    await import('./main');
    await until(() => logins.length === 1);
    await settle();
    expect(mockRuntime.start).not.toHaveBeenCalled();

    for (const wait of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) await nextLoginAfter(wait);
    await until(() => mockRuntime.start.mock.calls.length === 1);
    expect(mockRuntime.setConnected).toHaveBeenLastCalledWith(true);
    // Every login carries the last will of its own connection.
    expect(logins.map((login) => /"connection":(\d+)/.exec(login)?.[1])).toEqual(['1', '2', '3', '4', '5', '6', '7']);

    // An ordinary drop keeps the one second mqtt.js waits, and a refusal after it starts the waits over.
    for (const socket of sockets) socket.destroy();
    await settle();
    expect(mockRuntime.setConnected).toHaveBeenLastCalledWith(false);
    await nextLoginAfter(1_000);
    await nextLoginAfter(5_000);
    await until(() => mockRuntime.setConnected.mock.lastCall?.[0] === true);
  });

  test('connects with new credentials at once instead of waiting for the next attempt', async () => {
    answer = (login) => (login.includes('new-password') ? ACCEPTED : NOT_AUTHORIZED);
    await import('./main');
    await until(() => logins.length === 1);
    await settle();
    await nextLoginAfter(5_000);
    await nextLoginAfter(10_000);

    const { WagoRuntime } = await import('./runtime');
    const { reconnectCredentials } = jest.mocked(WagoRuntime).mock.calls[0][0];
    await reconnectCredentials?.({ username: 'permanent', password: 'new-password' } as never);
    // The clock stands still: no wait is involved.
    await until(() => logins.length === 4 && mockRuntime.start.mock.calls.length === 1);

    jest.advanceTimersByTime(5_000);
    await settle();
    expect(logins).toHaveLength(4);
  });

  test('starts the waits over for new credentials the broker does not know yet', async () => {
    answer = (_login, attempt) => (attempt <= 4 ? NOT_AUTHORIZED : ACCEPTED);
    await import('./main');
    await until(() => logins.length === 1);
    await settle();
    await nextLoginAfter(5_000);
    await nextLoginAfter(10_000);

    const { WagoRuntime } = await import('./runtime');
    const { reconnectCredentials } = jest.mocked(WagoRuntime).mock.calls[0][0];
    await reconnectCredentials?.({ username: 'permanent', password: 'new-password' } as never);
    await until(() => logins.length === 4);
    await settle();
    await nextLoginAfter(5_000);
    await until(() => mockRuntime.start.mock.calls.length === 1);
  });
});
