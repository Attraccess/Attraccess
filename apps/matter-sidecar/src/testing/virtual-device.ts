// Test-only: a virtual matter.js OnOff light, and the helpers that commission it and toggle it by driving the sidecar's
// controller from test code. This module is excluded from the shipped build (tsconfig.app.json) and is reachable
// through no HTTP route and no environment flag. Public commissioning and commands belong to later tickets.
import { Endpoint, Logger, LogLevel, Seconds, ServerNode, VendorId } from '@matter/main';
import { DoorLockServer, OnOffClient, PowerSourceServer } from '@matter/main/behaviors';
import { DoorLock, PowerSource } from '@matter/main/clusters';
import { DiscoveryCapabilitiesSchema, ManualPairingCodeCodec, QrPairingCodeCodec } from '@matter/main/types';
import { DoorLockDevice, OnOffLightDevice } from '@matter/main/devices';
import { NodeJsEnvironment } from '@matter/nodejs';
import { randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import type { MatterController } from '../fabric/controller';

/** Setup passcodes the Matter specification forbids, besides 0 and 99999999, which are out of range. */
const INVALID_PASSCODES = new Set([
  11111111, 22222222, 33333333, 44444444, 55555555, 66666666, 77777777, 88888888, 12345678, 87654321,
]);

/**
 * Random commissioning credentials. Test processes in parallel worktrees share the loopback mDNS, so a fixed
 * discriminator and passcode would let one test commission another test's device.
 */
export function randomCommissioningCredentials(): { passcode: number; discriminator: number } {
  let passcode = randomInt(1, 99_999_999);
  while (INVALID_PASSCODES.has(passcode)) passcode = randomInt(1, 99_999_999);
  return { passcode, discriminator: randomInt(0, 4096) };
}

type Credentials = ReturnType<typeof randomCommissioningCredentials>;
/** The device `commissionVirtualDevice` uses when the caller names none. */
let lastStarted: Credentials | undefined;

/** The setup codes of a virtual device, in every form a person can enter. */
export type SetupCodes = {
  /** The `MT:` QR payload. */
  qr: string;
  /** The 11-digit manual code (short discriminator, no vendor or product). */
  manual11: string;
  /** The 21-digit manual code (long form with vendor and product ID). */
  manual21: string;
};

const TEST_VENDOR_ID = 0xfff1;
const TEST_PRODUCT_ID = 0x8000;

export function setupCodesFor(
  { passcode, discriminator }: Credentials,
  { ble = false }: { ble?: boolean } = {},
): SetupCodes {
  return {
    qr: QrPairingCodeCodec.encode([
      {
        version: 0,
        vendorId: VendorId(TEST_VENDOR_ID),
        productId: TEST_PRODUCT_ID,
        flowType: 0,
        discoveryCapabilities: DiscoveryCapabilitiesSchema.encode(ble ? { ble: true } : { onIpNetwork: true }),
        discriminator,
        passcode,
      },
    ]),
    manual11: ManualPairingCodeCodec.encode({ discriminator, passcode }),
    manual21: ManualPairingCodeCodec.encode({
      discriminator,
      passcode,
      vendorId: VendorId(TEST_VENDOR_ID),
      productId: TEST_PRODUCT_ID,
    }),
  };
}

export type VirtualDevice = Credentials & {
  /** Every form of the device's setup code. */
  codes: SetupCodes;
  node: ServerNode;
  light: Endpoint<typeof OnOffLightDevice>;
  /** Fabric IDs the device lists, as decimal strings. */
  fabricIds(): string[];
  isOn(): boolean;
  stop(): Promise<void>;
};

/** Starts a commissionable OnOff light with its own storage and Matter port. */
export async function startVirtualDevice(
  storageDir: string,
  port: number,
  /** Fixed credentials, for a test that must know the code before the device is on the network. */
  fixed?: Credentials,
  /** Another device type for endpoint 1, such as a dimmable light or one whose commands are scripted. */
  deviceType: typeof OnOffLightDevice = OnOffLightDevice,
): Promise<VirtualDevice> {
  Logger.level = LogLevel.ERROR;
  const environment = NodeJsEnvironment();
  environment.vars.set('path.root', storageDir);
  environment.vars.set('storage.path', storageDir);
  environment.vars.set('runtime.signals', false);
  environment.vars.set('runtime.unhandlederrors', false);
  const credentials = fixed ?? randomCommissioningCredentials();
  const node = await ServerNode.create({
    environment,
    id: 'virtual-device',
    network: { port },
    commissioning: credentials,
    productDescription: { deviceType: OnOffLightDevice.deviceType, name: 'Virtual light' },
    basicInformation: {
      vendorName: 'Attraccess tests',
      vendorId: VendorId(0xfff1),
      nodeLabel: 'Virtual light',
      productName: 'Virtual light',
      productLabel: 'Virtual light',
      productId: 0x8000,
      serialNumber: 'virtual-1',
      uniqueId: 'virtual-1',
      hardwareVersion: 1,
      hardwareVersionString: '1',
      softwareVersion: 1,
      softwareVersionString: '1',
    },
  });
  const light = new Endpoint(deviceType, { id: 'light' });
  await node.add(light);
  await node.start();
  lastStarted = credentials;
  return {
    ...credentials,
    codes: setupCodesFor(credentials),
    node,
    light,
    fabricIds: () => Object.values(node.state.operationalCredentials.fabrics).map((fabric) => String(fabric.fabricId)),
    isOn: () => light.state.onOff.onOff,
    stop: () => node.close(),
  };
}

/**
 * Puts the mDNS of every matter.js environment created afterwards in this process (the virtual device's and the
 * controllers') on the loopback interface (`lo` on Linux, `lo0` on macOS), and returns a function that undoes it.
 *
 * By default matter.js advertises and scans on every non-loopback interface, and the controller opens its CASE
 * sessions (commissioning step 18 "Reconnect" and every later connection) to whichever advertised address it
 * prefers. Which interfaces exist and which of them carry multicast and the host's own traffic back to itself depends
 * on the machine: Wi-Fi, VPN tunnels (e.g. Tailscale), AWDL, bridges. On a macOS developer machine the reconnect
 * never succeeded and the test ran into its timeout, while Linux CI hosts passed. On loopback, device and controller
 * advertise, discover and connect over 127.0.0.1/::1 only, on every host. `MATTER_MDNS_NETWORKINTERFACE` set by the
 * caller wins.
 */
export function useLoopbackMdns(): () => void {
  const variable = 'MATTER_MDNS_NETWORKINTERFACE';
  const previous = process.env[variable];
  if (previous === undefined) {
    const loopback = Object.entries(networkInterfaces()).find(([, addresses]) =>
      addresses?.some((address) => address.internal),
    )?.[0];
    if (loopback === undefined) throw new Error('No loopback network interface found.');
    process.env[variable] = loopback;
  }
  return () => {
    if (previous === undefined) delete process.env[variable];
    else process.env[variable] = previous;
  };
}

/**
 * Commissions the virtual device into the controller's fabric and returns the node ID it received. Without `device`,
 * the device this process started last is commissioned.
 */
export async function commissionVirtualDevice(controller: MatterController, device?: Credentials): Promise<string> {
  const credentials = device ?? lastStarted;
  if (!credentials) throw new Error('No virtual device was started.');
  const peer = await controller.serverNode.peers.commission({
    passcode: credentials.passcode,
    discriminator: credentials.discriminator,
    timeout: Seconds(60),
  });
  return String(peer.state.commissioning.peerAddress?.nodeId);
}

export async function onlinePeer(controller: MatterController, nodeId: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const peer = [...controller.serverNode.peers].find(
      (candidate) => String(candidate.state.commissioning.peerAddress?.nodeId) === nodeId,
    );
    if (peer?.lifecycle.isOnline) return peer;
    if (Date.now() > deadline) throw new Error(`The commissioned node ${nodeId} did not come online.`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Sends one OnOff `toggle` to the commissioned node, once it is reachable. */
export async function toggleDevice(controller: MatterController, nodeId: string, timeoutMs = 60_000): Promise<void> {
  const peer = await onlinePeer(controller, nodeId, timeoutMs);
  await peer.endpoints.for(1).commandsOf(OnOffClient).toggle();
}

/**
 * Opens an Enhanced Commissioning Window on a node the controller has commissioned, as another ecosystem's "share"
 * button does, and returns the codes a person would type or scan. `nodeId` is the node ID in that controller's fabric.
 */
export async function openSharingWindow(
  controller: MatterController,
  nodeId: string,
  seconds = 180,
): Promise<{ manual: string; qr: string }> {
  const peer = await onlinePeer(controller, nodeId, 60_000);
  const window = await peer.openEnhancedCommissioningWindow(Seconds(seconds));
  return { manual: window.manualPairingCode, qr: window.qrPairingCode };
}

/** The door lock endpoint: DoorLock with a door position sensor, plus a replaceable battery. */
const VirtualLockDevice = DoorLockDevice.with(
  DoorLockServer.with('DoorPositionSensor'),
  PowerSourceServer.with('Battery'),
);

export type VirtualLock = Credentials & {
  codes: SetupCodes;
  node: ServerNode;
  lock: Endpoint<typeof VirtualLockDevice>;
  storageDir: string;
  port: number;
  /** Changes the lock state as the device would after a turn of the knob. */
  setLockState(state: DoorLock.LockState): Promise<void>;
  setDoorState(state: DoorLock.DoorState): Promise<void>;
  setBattery(percent: number): Promise<void>;
  /** Emits a LockOperation event, as a keypad, a key or another fabric would cause. */
  emitLockOperation(type: DoorLock.LockOperationType, source: DoorLock.OperationSource): Promise<void>;
  emitLockOperationError(type: DoorLock.LockOperationType, error: DoorLock.OperationError): Promise<void>;
  emitAlarm(code: DoorLock.AlarmCode): Promise<void>;
  fabricIds(): string[];
  stop(): Promise<void>;
};

/**
 * Starts a commissionable door lock (DoorLock and a battery PowerSource) with its own storage and Matter port. Starting
 * it again with the same `storageDir` restarts the same device: it keeps its fabrics and its event numbers.
 */
export async function startVirtualLock(storageDir: string, port: number, fixed?: Credentials): Promise<VirtualLock> {
  Logger.level = LogLevel.ERROR;
  const environment = NodeJsEnvironment();
  environment.vars.set('path.root', storageDir);
  environment.vars.set('storage.path', storageDir);
  environment.vars.set('runtime.signals', false);
  environment.vars.set('runtime.unhandlederrors', false);
  const credentials = fixed ?? randomCommissioningCredentials();
  const node = await ServerNode.create({
    environment,
    id: 'virtual-lock',
    network: { port },
    commissioning: credentials,
    productDescription: { deviceType: DoorLockDevice.deviceType, name: 'Virtual lock' },
    basicInformation: {
      vendorName: 'Attraccess tests',
      vendorId: VendorId(TEST_VENDOR_ID),
      nodeLabel: 'Virtual lock',
      productName: 'Virtual lock',
      productLabel: 'Virtual lock',
      productId: 0x8001,
      serialNumber: 'virtual-lock-1',
      uniqueId: 'virtual-lock-1',
      hardwareVersion: 1,
      hardwareVersionString: '1',
      softwareVersion: 1,
      softwareVersionString: '1',
    },
  });
  const lock = new Endpoint(VirtualLockDevice, {
    id: 'lock',
    doorLock: {
      lockState: DoorLock.LockState.Locked,
      lockType: DoorLock.LockType.DeadBolt,
      actuatorEnabled: true,
      operatingMode: DoorLock.OperatingMode.Normal,
      doorState: DoorLock.DoorState.DoorClosed,
    },
    powerSource: {
      status: PowerSource.PowerSourceStatus.Active,
      order: 0,
      description: 'Battery',
      batChargeLevel: PowerSource.BatChargeLevel.Ok,
      batReplacementNeeded: false,
      batReplaceability: PowerSource.BatReplaceability.UserReplaceable,
      batPercentRemaining: 180,
    },
  });
  await node.add(lock);
  await node.start();
  lastStarted = credentials;
  const emit = async (
    name: 'lockOperation' | 'lockOperationError' | 'doorLockAlarm',
    payload: Record<string, unknown>,
  ) =>
    await lock.act((agent) => {
      const events = agent.get(DoorLockServer).events as unknown as Record<
        string,
        { emit(payload: unknown, context: unknown): void }
      >;
      events[name].emit(payload, agent.context);
    });
  return {
    ...credentials,
    codes: setupCodesFor(credentials),
    node,
    lock,
    storageDir,
    port,
    setLockState: async (lockState) => {
      await lock.set({ doorLock: { lockState } });
    },
    setDoorState: async (doorState) => {
      await lock.set({ doorLock: { doorState } });
    },
    setBattery: async (percent) => {
      await lock.set({ powerSource: { batPercentRemaining: Math.round(percent * 2) } });
    },
    emitLockOperation: (lockOperationType, operationSource) =>
      emit('lockOperation', {
        lockOperationType,
        operationSource,
        userIndex: null,
        fabricIndex: null,
        sourceNode: null,
      }),
    emitLockOperationError: (lockOperationType, operationError) =>
      emit('lockOperationError', {
        lockOperationType,
        operationSource: DoorLock.OperationSource.Keypad,
        operationError,
        userIndex: null,
        fabricIndex: null,
        sourceNode: null,
      }),
    emitAlarm: (alarmCode) => emit('doorLockAlarm', { alarmCode }),
    fabricIds: () => Object.values(node.state.operationalCredentials.fabrics).map((fabric) => String(fabric.fabricId)),
    stop: () => node.close(),
  };
}
