import { randomUUID } from 'node:crypto';
import { connect, type MqttClient } from 'mqtt';
import { HEARTBEAT_INTERVAL_MS, MQTT_KEEPALIVE_SECONDS } from '../../shared/capabilities';
import { lastWill } from './runtime/identity/last-will';
import { CC100_MODBUS_PROFILE_ID, CC100_SERIAL_PATH, isCc100HardwareProfile } from '../../shared/hardware-profile';
import { Cc100OnboardIoAdapter } from './io/adapters';
import { SharedMemoryOnboardIo } from './io/shared-memory';
import { ModbusDeviceRouter } from './modbus/routing/adapter';
import { JsonStateStore, WagoRuntime, type DiscoveryClaim } from './runtime';
import { MAX_CLAIM_BYTES } from './runtime/limits';
import { ReportedMarker } from './reported-marker';
import { RunLed } from './io/status-led';
import { shutdownPolicy, shutdownRuntime } from './shutdown';
import { MqttTransport } from './transport/mqtt';
import { backOffWhileRefused } from './transport/refusal-back-off';

const hardwareId = required('WAGO_HARDWARE_ID');
const defaultPrefix = process.env.WAGO_MQTT_PREFIX ?? 'attraccess/wago';
const statePath = process.env.WAGO_STATE_PATH ?? '/var/lib/attraccess-wago/state.json';
const pairingCode = required('WAGO_PAIRING_CODE');
const enrollmentSecret = required('WAGO_ENROLLMENT_SECRET');
const store = new JsonStateStore(statePath);
if (process.env.WAGO_IO_PATHS)
  throw new Error('WAGO_IO_PATHS is no longer supported; redeploy with the firmware-31 digital hardware profile');
const hardwareProfile = required('WAGO_HARDWARE_PROFILE');
if (!isCc100HardwareProfile(hardwareProfile)) throw new Error('unsupported WAGO_HARDWARE_PROFILE');
// The installer sets shared-memory on the 751-9402 and passes its coprocessor block instead of the DIN/DOUT registers.
const onboardIo = process.env.WAGO_ONBOARD_IO ?? 'registers';
if (onboardIo !== 'registers' && onboardIo !== 'shared-memory') throw new Error('unsupported WAGO_ONBOARD_IO');
const sharedMemory = onboardIo === 'shared-memory' ? new SharedMemoryOnboardIo() : undefined;
const onboard = new Cc100OnboardIoAdapter(undefined, sharedMemory);
const adapter =
  hardwareProfile === CC100_MODBUS_PROFILE_ID
    ? new ModbusDeviceRouter(onboard, undefined, [CC100_SERIAL_PATH])
    : onboard;
const mqttUrl = required('WAGO_MQTT_URL');
let client: MqttClient | undefined;
let heartbeatTimer: NodeJS.Timeout | undefined;
let measurementTimer: NodeJS.Timeout | undefined;
let inputTimer: NodeJS.Timeout | undefined;
let disconnectRuntime: (() => Promise<void>) | undefined;
let decommissionRuntime: (() => Promise<void>) | undefined;
// The update script on the controller waits for this file before it discards the previous container.
const reported = new ReportedMarker(statePath, () => client?.connected === true, logRuntimeError);
const runLed = new RunLed();
runLed.set('starting');

void handleAsync(start);

async function start(): Promise<void> {
  const persistedCredentials = (await store.load()).credentials;
  const credentials =
    process.env.WAGO_MQTT_USE_ENV_CREDENTIALS === 'true'
      ? {
          username: required('WAGO_MQTT_USERNAME'),
          password: required('WAGO_MQTT_PASSWORD'),
          prefix: persistedCredentials?.prefix,
        }
      : persistedCredentials;
  connectRuntime(credentials);
}

function connectRuntime(credentials?: DiscoveryClaim): void {
  const prefix = credentials?.prefix ?? defaultPrefix;
  const username = credentials?.username ?? required('WAGO_MQTT_USERNAME');
  const connectionIdentity = { streamId: randomUUID(), connection: 1 };
  client = connect(mqttUrl, {
    clientId: username,
    keepalive: MQTT_KEEPALIVE_SECONDS,
    // A broker that restarts may refuse logins for a while; without this, mqtt.js never tries again.
    reconnectOnConnackError: true,
    // Only the permanent identity may publish below the controller topic; discovery registers no will.
    ...(credentials ? { will: lastWill(prefix, hardwareId, connectionIdentity) } : {}),
    username,
    password: credentials?.password ?? required('WAGO_MQTT_PASSWORD'),
    ...(mqttUrl.startsWith('mqtts://') && process.env.WAGO_MQTT_TLS_INSECURE === 'true'
      ? { rejectUnauthorized: false }
      : {}),
    ...(mqttUrl.startsWith('mqtts://') && process.env.WAGO_MQTT_TLS_SERVERNAME
      ? { servername: process.env.WAGO_MQTT_TLS_SERVERNAME }
      : {}),
  });
  const activeClient = client;
  backOffWhileRefused(activeClient);
  const transport = new MqttTransport(activeClient, logRuntimeError);
  activeClient.on('error', logRuntimeError);
  const runtime = new WagoRuntime({
    hardwareId,
    prefix,
    pairingCode,
    enrollmentSecret,
    connectionIdentity,
    store,
    transport,
    device: adapter,
    onReadiness: (readiness) => {
      const { connected, configurationAccepted, ready } = readiness;
      runLed.set(ready ? 'ready' : !connected ? 'disconnected' : !configurationAccepted ? 'unconfigured' : 'fault');
      reported.readiness(readiness);
    },
    onHeartbeat: () => reported.heartbeatAcknowledged(),
  });
  disconnectRuntime = () => runtime.setConnected(false);
  decommissionRuntime = async () => {
    try {
      await runtime.decommission();
    } finally {
      // A removed 751-9402 gets its terminals back as inputs, and the WBM I/O check its write permission, also when
      // an output could not be switched off: inputs are the safe state.
      await sharedMemory?.release();
    }
  };
  // Outputs follow their disconnect policies from process start, even while the broker is unreachable.
  if (credentials)
    void handleAsync(async () => {
      // The link counts as down until the broker has been reached.
      await runtime.setConnected(false);
      await runtime.restore();
    });
  let initialized = false;
  let connected = false;
  let starting = false;
  let retryStartup = false;
  let started = false;
  let discoverySubscribed = false;
  const pendingConnectionStates: boolean[] = [];

  const applyConnectionState = (state: boolean): void => {
    connected = state;
    if (activeClient !== client || !credentials) return;
    if (!initialized) {
      pendingConnectionStates.push(state);
      return;
    }
    void handleAsync(() => runtime.setConnected(state));
  };

  const activateConnectionHandling = async (): Promise<void> => {
    if (initialized) return;
    if (!pendingConnectionStates.length && !connected) pendingConnectionStates.push(false);
    while (pendingConnectionStates.length > 0) {
      const state = pendingConnectionStates.shift();
      if (state !== undefined) await handleAsync(() => runtime.setConnected(state));
    }
    initialized = true;
  };

  const initializeOnConnect = async (): Promise<void> => {
    if (activeClient !== client || started) return;
    if (starting) {
      retryStartup = true;
      return;
    }
    starting = true;
    retryStartup = false;
    try {
      if (!credentials) {
        runLed.set('pairing');
        if (!discoverySubscribed) {
          await transport.subscribe(
            runtime.discoveryClaimTopic(),
            async (payload) => {
              const claim = await runtime.receiveDiscoveryClaim(payload);
              if (!claim || activeClient !== client) return;
              activeClient.end(true, () => connectRuntime(claim));
            },
            { maxBytes: MAX_CLAIM_BYTES },
          );
          discoverySubscribed = true;
        }
        await runtime.publishDiscoveryAnnouncement();
        return;
      }
      try {
        await runtime.start(activateConnectionHandling);
      } finally {
        // Also activate if subscriptions fail after commands become reachable.
        await activateConnectionHandling();
      }
      started = true;
      reported.startupCompleted();
      heartbeatTimer = setInterval(
        () => void handleAsync(() => runtime.publishHeartbeat()),
        HEARTBEAT_INTERVAL_MS,
      ).unref();
      // The router applies each measurement's minimum interval; this is only the scheduler tick.
      measurementTimer = setInterval(
        () => void handleAsync(() => runtime.publishMeasurements()),
        hardwareProfile === CC100_MODBUS_PROFILE_ID ? 100 : 5000,
      ).unref();
      inputTimer = setInterval(() => void handleAsync(() => runtime.pollInputs()), 250).unref();
    } finally {
      starting = false;
      if (retryStartup && activeClient.connected) void handleAsync(initializeOnConnect);
    }
  };
  activeClient.on('connect', () => void handleAsync(initializeOnConnect));
  activeClient.on('close', () => {
    if (activeClient === client) runLed.set('disconnected');
    // The next CONNECT carries these options: its will and messages name the new connection.
    if (credentials) {
      connectionIdentity.connection += 1;
      activeClient.options.will = lastWill(prefix, hardwareId, connectionIdentity);
    }
    applyConnectionState(false);
  });
  activeClient.on('connect', () => applyConnectionState(true));
}

process.on('SIGTERM', () => {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (measurementTimer) clearInterval(measurementTimer);
  if (inputTimer) clearInterval(inputTimer);
  runLed.stop();
  const activeClient = client;
  const end = activeClient && (() => new Promise<void>((resolve) => activeClient.end(true, () => resolve())));
  // A removal marks the state volume first: then every output switches off instead of following its policy.
  const stop = shutdownPolicy(statePath, { disconnect: disconnectRuntime, decommission: decommissionRuntime });
  void shutdownRuntime(stop, end, logRuntimeError).finally(() => process.exit(0));
});

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}
function handleAsync(callback: () => void | Promise<void>): Promise<void> {
  return Promise.resolve().then(callback).catch(logRuntimeError);
}
function logRuntimeError(error: unknown): void {
  process.stderr.write(
    `WAGO CC100 runtime callback failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
}
