// Test-only: a door lock whose features a test chooses, with a battery Power Source. Excluded from the shipped build.
import { Endpoint } from '@matter/main';
import { DoorLockServer, PowerSourceServer } from '@matter/main/behaviors';
import { DoorLock, PowerSource } from '@matter/main/clusters';
import { DoorLockDevice } from '@matter/main/devices';
import { startVirtualNode, type ClusterValues, type Credentials, type VirtualNode } from './virtual-node';

/** `replaceable`: a primary cell the user swaps. `rechargeable`: a built-in battery that charges. */
export type BatteryKind = 'replaceable' | 'rechargeable';

/** The battery attributes of the Power Source cluster a test may change. */
export type BatteryValues = Partial<{
  status: PowerSource.PowerSourceStatus;
  /** Half percent: 0..200. */
  batPercentRemaining: number | null;
  batChargeLevel: PowerSource.BatChargeLevel;
  batReplacementNeeded: boolean;
  batReplacementDescription: string;
  batQuantity: number;
  /** Millivolts. */
  batVoltage: number | null;
  batChargeState: PowerSource.BatChargeState;
  activeBatChargeFaults: PowerSource.BatChargeFault[];
  activeBatFaults: PowerSource.BatFault[];
}>;

/** The Power Source behavior with the battery feature, and its initial values for `kind`. */
export function batteryPowerSource(kind: BatteryKind, values: BatteryValues = {}) {
  const common = {
    status: PowerSource.PowerSourceStatus.Active,
    order: 0,
    description: 'Battery',
    batVoltage: 3_000,
    batPercentRemaining: 180,
    batChargeLevel: PowerSource.BatChargeLevel.Ok,
    batReplacementNeeded: false,
    activeBatFaults: [],
  };
  if (kind === 'replaceable') {
    return {
      behavior: PowerSourceServer.with('Battery', 'Replaceable'),
      state: {
        ...common,
        batReplaceability: PowerSource.BatReplaceability.UserReplaceable,
        batReplacementDescription: 'CR123A',
        batQuantity: 2,
        ...values,
      },
    };
  }
  return {
    behavior: PowerSourceServer.with('Battery', 'Rechargeable'),
    state: {
      ...common,
      batReplaceability: PowerSource.BatReplaceability.NotReplaceable,
      batChargeState: PowerSource.BatChargeState.IsNotCharging,
      batFunctionalWhileCharging: true,
      activeBatChargeFaults: [],
      ...values,
    },
  };
}

export type ConfigurableLockOptions = {
  fixed?: Credentials;
  /** The UnboltDoor command and the Unlatched lock state (feature UBOLT). */
  unbolting?: boolean;
  /** DoorState and its events (feature DPS). */
  doorPositionSensor?: boolean;
  /**
   * Turns on RequirePINforRemoteOperation, with the PIN, user and over-the-air credential features it depends on. A
   * remote Lock, Unlock or Unbolt without a valid PIN is then refused with FAILURE. Provision PINs over Matter
   * (SetUser and SetCredential, both timed).
   */
  requirePinForRemoteOperation?: boolean;
  /** The battery of the lock; `false` for a lock without Power Source. Default `replaceable`. */
  battery?: BatteryKind | false;
  batteryValues?: BatteryValues;
  /** Further initial values, keyed by behavior ID. */
  initial?: ClusterValues;
};

export type ConfigurableLock = VirtualNode & {
  setLockState(state: DoorLock.LockState): Promise<void>;
  /** Changes battery attributes, as a draining or charging battery would. */
  setBattery(values: BatteryValues): Promise<void>;
};

type LockFeature = 'Unbolting' | 'DoorPositionSensor' | 'PinCredential' | 'CredentialOverTheAirAccess' | 'User';

/**
 * Starts a commissionable door lock with the features the test asks for, and (unless `battery: false`) a battery Power
 * Source on the same endpoint. Lock, Unlock and UnboltDoor are timed commands: a controller must send them as timed
 * invokes.
 */
export async function startConfigurableLock(
  storageDir: string,
  port: number,
  options: ConfigurableLockOptions = {},
): Promise<ConfigurableLock> {
  const features: LockFeature[] = [];
  if (options.unbolting) features.push('Unbolting');
  if (options.doorPositionSensor) features.push('DoorPositionSensor');
  if (options.requirePinForRemoteOperation) features.push('PinCredential', 'CredentialOverTheAirAccess', 'User');
  const doorLock = {
    lockState: DoorLock.LockState.Locked,
    lockType: DoorLock.LockType.DeadBolt,
    actuatorEnabled: true,
    operatingMode: DoorLock.OperatingMode.Normal,
    ...(options.doorPositionSensor ? { doorState: DoorLock.DoorState.DoorClosed } : {}),
    ...(options.requirePinForRemoteOperation
      ? {
          requirePinForRemoteOperation: true,
          numberOfTotalUsersSupported: 10,
          numberOfPinUsersSupported: 10,
          numberOfCredentialsSupportedPerUser: 2,
          minPinCodeLength: 4,
          maxPinCodeLength: 8,
          wrongCodeEntryLimit: 5,
          userCodeTemporaryDisableTime: 10,
          credentialRulesSupport: { single: true },
          expiringUserTimeout: 10,
        }
      : {}),
    ...options.initial?.doorLock,
  };
  const battery = options.battery ?? 'replaceable';
  const power = battery ? batteryPowerSource(battery, options.batteryValues) : null;
  const lockBehavior = DoorLockServer.with(...features);
  const deviceType = power ? DoorLockDevice.with(lockBehavior, power.behavior) : DoorLockDevice.with(lockBehavior);
  const endpoint = new Endpoint(
    deviceType as typeof DoorLockDevice,
    {
      id: 'lock',
      ...options.initial,
      doorLock,
      ...(power ? { powerSource: { ...power.state, ...options.initial?.powerSource } } : {}),
    } as never,
  );
  const device = await startVirtualNode(
    {
      storageDir,
      port,
      fixed: options.fixed,
      name: 'Configurable lock',
      serial: 'virtual-configurable-lock',
      productId: 0x8010,
      deviceType: DoorLockDevice.deviceType,
    },
    endpoint,
  );
  return {
    ...device,
    setLockState: (lockState) => device.set({ doorLock: { lockState } }),
    setBattery: (values) => device.set({ powerSource: values }),
  };
}
