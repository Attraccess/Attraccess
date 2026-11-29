import { EventEmitter } from 'node:events';

class FakeMqtt extends EventEmitter {
  connected = true;
  outgoing = {};
  options: Record<string, unknown> = {};
  stream = { destroy: jest.fn() };
  removeOutgoingMessage = jest.fn();
  subscribe = jest.fn((_topic, _options, callback) => callback());
  publish = jest.fn((_topic, _payload, _options, callback) => callback());
  end = jest.fn((_force?, callback?) => callback?.());
}

const mockClients: FakeMqtt[] = [];
let mockState: Record<string, unknown>;
const mockStore = {
  load: jest.fn(async () => mockState),
  save: jest.fn(async (state) => {
    mockState = structuredClone(state);
  }),
};
const mockRuntime = {
  start: jest.fn(async (ready) => ready?.()),
  setConnected: jest.fn(async () => undefined),
  publishHeartbeat: jest.fn(async () => undefined),
  publishMeasurements: jest.fn(async () => undefined),
  pollInputs: jest.fn(async () => undefined),
  acknowledgeCredentialRotation: jest.fn(async () => undefined),
  retryCredentialRotationSubscription: jest.fn(async () => undefined),
};
const mockDevice = { restore: jest.fn(), read: jest.fn(async () => true) };
jest.mock('mqtt', () => ({
  connect: jest.fn(() => {
    const client = new FakeMqtt();
    mockClients.push(client);
    return client;
  }),
}));
jest.mock('./runtime', () => ({
  JsonStateStore: jest.fn(() => mockStore),
  WagoRuntime: jest.fn(() => mockRuntime),
  validateDesired: jest.fn(() => []),
}));
jest.mock('./io/adapters', () => ({ Cc100OnboardIoAdapter: jest.fn(() => mockDevice) }));
jest.mock('./simulator/device', () => ({ SimulatorDeviceAdapter: jest.fn(() => mockDevice) }));

const originalEnv = { ...process.env };
const originalExitCode = process.exitCode;
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
let handlers: Map<string, (...args: unknown[]) => void>;
beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockClients.length = 0;
  mockState = {};
  handlers = new Map();
  process.env = {
    ...originalEnv,
    WAGO_MQTT_URL: 'mqtt://simulator.test',
    WAGO_HARDWARE_ID: 'test-device',
    WAGO_PAIRING_CODE: '123456',
    WAGO_ENROLLMENT_SECRET: 'local-secret',
    WAGO_ENROLLMENT_USERNAME: 'enrollment',
    WAGO_ENROLLMENT_PASSWORD: 'local-password',
    WAGO_INITIAL_VALUES: '{"point":true,"number":2}',
  };
  jest.spyOn(process, 'on').mockImplementation(((event, callback) => {
    handlers.set(event, callback);
    return process;
  }) as typeof process.on);
  // The simulator's failure path disconnects IPC; never close Jest's worker channel.
  if (process.disconnect) jest.spyOn(process, 'disconnect').mockImplementation(() => undefined);
  jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  jest.spyOn(process.stderr, 'write').mockReturnValue(true);
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  process.env = originalEnv;
  process.exitCode = originalExitCode;
});

test.each([
  ['mqtt://broker.test', undefined, undefined, {}],
  ['mqtts://broker.test', 'true', 'broker.internal', { rejectUnauthorized: false, servername: 'broker.internal' }],
])('uses configured MQTT transport %s', async (url, insecure, servername, options) => {
  process.env.WAGO_MQTT_URL = url;
  process.env.WAGO_MQTT_USERNAME = 'enrollment';
  process.env.WAGO_MQTT_PASSWORD = 'fixture-only';
  process.env.WAGO_HARDWARE_PROFILE = 'cc100-751-9301-fw31-digital-v1';
  if (insecure) process.env.WAGO_MQTT_TLS_INSECURE = insecure;
  if (servername) process.env.WAGO_MQTT_TLS_SERVERNAME = servername;
  await import('./main');
  await flush();
  const { connect } = await import('mqtt');
  expect(connect).toHaveBeenCalledWith(url, expect.objectContaining(options));
  if (url.startsWith('mqtt://')) {
    expect(jest.mocked(connect).mock.calls[0][1]).not.toHaveProperty('rejectUnauthorized');
    expect(jest.mocked(connect).mock.calls[0][1]).not.toHaveProperty('servername');
  }
});

test('enrolls, persists a claim before acknowledgment, and reconnects operationally', async () => {
  await boot();
  const enrollment = mockClients[0];
  enrollment.emit('connect');
  await flush();
  expect(enrollment.publish).toHaveBeenCalledWith(
    'attraccess/wago/discovery/test-device',
    expect.stringContaining('123456'),
    expect.anything(),
    expect.any(Function),
  );
  enrollment.emit(
    'message',
    'attraccess/wago/discovery/test-device/claim',
    Buffer.from(
      JSON.stringify({
        username: 'permanent',
        password: 'new-password',
        configuration: { namespace: '/local/wago/' },
        acknowledgementToken: 'ack-token',
      }),
    ),
  );
  await flush();
  expect(mockState).toEqual(
    expect.objectContaining({
      credentials: { username: 'permanent', password: 'new-password' },
      operationalPrefix: 'local/wago',
    }),
  );
  expect(enrollment.publish).toHaveBeenCalledWith(
    'attraccess/wago/discovery/test-device/claim/ack',
    JSON.stringify({ acknowledgementToken: 'ack-token' }),
    expect.anything(),
    expect.any(Function),
  );
  expect(mockStore.save.mock.invocationCallOrder.at(-1)).toBeLessThan(enrollment.end.mock.invocationCallOrder[0]);
  const operational = mockClients[1];
  const { connect } = await import('mqtt');
  const [, enrollmentOptions] = jest.mocked(connect).mock.calls[0] as unknown as [string, Record<string, unknown>];
  expect(enrollmentOptions).not.toHaveProperty('will');
  operational.emit('connect');
  await flush();
  expect(mockRuntime.start).toHaveBeenCalledTimes(1);
  operational.emit('close');
  await flush();
  expect(mockRuntime.setConnected).toHaveBeenLastCalledWith(false);
  // The next CONNECT announces the next connection, so a late will of this one cannot mark the controller offline.
  const will = operational.options.will as { topic: string; payload: Buffer };
  expect(will.topic).toBe('local/wago/v1/controllers/test-device/last-will');
  expect(JSON.parse(will.payload.toString())).toEqual({ streamId: expect.any(String), connection: 2 });
  operational.emit('connect');
  await flush();
  expect(mockRuntime.start).toHaveBeenCalledTimes(1);
  expect(mockRuntime.publishHeartbeat).toHaveBeenCalled();
});

test('does not acknowledge or reconnect when a claim is invalid', async () => {
  await boot();
  mockClients[0].emit('connect');
  await flush();
  mockClients[0].emit(
    'message',
    'attraccess/wago/discovery/test-device/claim',
    Buffer.from('{"username":"missing-password"}'),
  );
  await flush();
  expect(mockClients).toHaveLength(1);
  expect(mockState.credentials).toBeUndefined();
  expect(mockClients[0].end).not.toHaveBeenCalled();
});

test('drops a claim over 64 KiB before decoding it', async () => {
  await boot();
  mockClients[0].emit('connect');
  await flush();
  mockClients[0].emit(
    'message',
    'attraccess/wago/discovery/test-device/claim',
    Buffer.from(
      JSON.stringify({
        username: 'permanent',
        password: 'p'.repeat(64 * 1024),
        configuration: { namespace: '/local/wago/' },
      }),
    ),
  );
  await flush();
  expect(mockState.credentials).toBeUndefined();
  expect(mockClients[0].end).not.toHaveBeenCalled();
});

test('restores persisted identity and rejects a conflicting hardware ID', async () => {
  mockState = { simulatorHardwareId: 'other-device', credentials: { username: 'u', password: 'p' } };
  await boot();
  expect(process.exitCode).toBe(1);
  expect(mockClients).toHaveLength(0);
});

test.each(['null', '[]', '{"point":"invalid"}'])('rejects invalid initial values %s', async (values) => {
  process.env.WAGO_INITIAL_VALUES = values;
  await expect(import('./simulator')).rejects.toThrow('WAGO_INITIAL_VALUES');
});

test.each(['0', '-1', '1.5', '2147483648'])('rejects invalid timer interval %s', async (value) => {
  process.env.WAGO_HEARTBEAT_INTERVAL_MS = value;
  await expect(import('./simulator')).rejects.toThrow('positive timer interval');
});

test('answers IPC device reads and ignores malformed messages', async () => {
  const originalSend = process.send;
  const send = jest.fn();
  process.send = send;
  try {
    mockState = {
      credentials: { username: 'u', password: 'p' },
      accepted: {
        snapshot: {
          logicalChannels: [{ id: 'load', physicalPointId: 'point' }],
          physicalPoints: [{ id: 'point' }],
        },
      },
    };
    await boot();
    const receive = handlers.get('message');
    receive?.(null);
    receive?.({ type: 'unrelated', id: 'ignore', channelId: 'load' });
    receive?.({ type: 'simulator-read', id: 'missing', channelId: 'absent' });
    receive?.({ type: 'simulator-read', id: 'valid', channelId: 'load' });
    await flush();
    expect(send.mock.calls).toEqual([
      [{ type: 'simulator-read-result', id: 'missing', error: 'unknown channel' }],
      [{ type: 'simulator-read-result', id: 'valid', value: true }],
    ]);
  } finally {
    process.send = originalSend;
  }
});

test('production entrypoint drains connection states during startup and handles reconnects', async () => {
  process.env.WAGO_HARDWARE_PROFILE = 'cc100-751-9301-fw31-digital-v1';
  delete process.env.WAGO_IO_PATHS;
  delete process.env.WAGO_MQTT_USE_ENV_CREDENTIALS;
  mockState = { credentials: { username: 'permanent', password: 'persisted' } };
  await import('./main');
  await flush();
  const client = mockClients[0];
  client.emit('connect');
  client.emit('close');
  await flush();
  expect(mockRuntime.start).toHaveBeenCalledTimes(1);
  expect(mockRuntime.setConnected.mock.calls).toEqual([[true], [false]]);
  client.emit('connect');
  await flush();
  expect(mockRuntime.retryCredentialRotationSubscription).toHaveBeenCalled();
  expect(mockRuntime.setConnected).toHaveBeenLastCalledWith(true);
  expect(mockRuntime.acknowledgeCredentialRotation).toHaveBeenCalledWith(mockState.credentials);
});

test('production entrypoint retries interrupted startup after reconnect and installs telemetry timers once', async () => {
  process.env.WAGO_HARDWARE_PROFILE = 'cc100-751-9301-fw31-digital-rtu-v1';
  delete process.env.WAGO_IO_PATHS;
  mockState = { credentials: { username: 'permanent', password: 'persisted' } };
  let failStartup!: (error: Error) => void;
  mockRuntime.start.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => (failStartup = reject)));
  await import('./main');
  await flush();
  const client = mockClients[0];
  client.emit('connect');
  await flush();
  client.connected = false;
  client.emit('close');
  await flush();
  client.connected = true;
  client.emit('connect');
  await flush();
  // Reconnect can arrive before slow disconnect handling has unwound startup.
  failStartup(new Error('MQTT subscribe acknowledgment timed out'));
  await flush();
  expect(mockRuntime.start).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(100);
  expect(mockRuntime.publishMeasurements).toHaveBeenCalledTimes(1);
  client.emit('connect');
  await flush();
  await jest.advanceTimersByTimeAsync(100);
  expect(mockRuntime.start).toHaveBeenCalledTimes(2);
  expect(mockRuntime.publishMeasurements).toHaveBeenCalledTimes(2);
});

test('boots after an SSH MQTT refresh using permanent state credentials and the recreated broker environment', async () => {
  process.env.WAGO_HARDWARE_PROFILE = 'cc100-751-9301-fw31-digital-v1';
  delete process.env.WAGO_IO_PATHS;
  process.env.WAGO_MQTT_URL = 'mqtts://new-broker.test:8883';
  process.env.WAGO_MQTT_USE_ENV_CREDENTIALS = 'false';
  process.env.WAGO_MQTT_USERNAME = 'old-environment-username';
  process.env.WAGO_MQTT_PASSWORD = 'old-environment-password';
  mockState = {
    credentials: {
      username: 'wago-controller-test-device',
      password: 'refreshed-device-password',
      prefix: 'attraccess/wago',
      credentialEpoch: '22222222-2222-4222-8222-222222222222',
    },
    credentialRotation: { revision: 1, token: 'fresh-ssh-operation-token' },
  };
  await import('./main');
  await flush();
  const { connect } = await import('mqtt');
  expect(connect).toHaveBeenCalledWith(
    'mqtts://new-broker.test:8883',
    expect.objectContaining({
      username: 'wago-controller-test-device',
      password: 'refreshed-device-password',
    }),
  );
  mockClients[0].emit('connect');
  await flush();
  expect(mockRuntime.acknowledgeCredentialRotation).toHaveBeenCalledWith(mockState.credentials);
});

test('production RTU profile routes Modbus devices and schedules their configured polling intervals', async () => {
  process.env.WAGO_HARDWARE_PROFILE = 'cc100-751-9301-fw31-digital-rtu-v1';
  delete process.env.WAGO_IO_PATHS;
  mockState = { credentials: { username: 'permanent', password: 'persisted' } };
  await import('./main');
  await flush();
  const { WagoRuntime } = await import('./runtime');
  const { ModbusDeviceRouter } = await import('./modbus/routing/adapter');
  expect(jest.mocked(WagoRuntime).mock.calls[0][0].device).toBeInstanceOf(ModbusDeviceRouter);
  mockClients[0].emit('connect');
  await flush();
  await jest.advanceTimersByTimeAsync(100);
  expect(mockRuntime.publishMeasurements).toHaveBeenCalledTimes(1);
  const { connect } = await import('mqtt');
  expect(connect).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ keepalive: 10, will: expect.objectContaining({ qos: 1, retain: false }) }),
  );
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockRuntime.publishHeartbeat).toHaveBeenCalledTimes(1);
});

export async function boot() {
  await import('./simulator');
  await flush();
}
