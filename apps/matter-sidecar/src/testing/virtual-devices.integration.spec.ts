import { Logger, LogLevel } from '@matter/main';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freeUdpPort } from './ports';
import {
  startVirtualAirQualitySensor,
  startVirtualColorLight,
  startVirtualFan,
  startVirtualFlowSensor,
  startVirtualLeakDetector,
  startVirtualLightSensor,
  startVirtualPowerMeter,
  startVirtualPressureSensor,
  startVirtualSmokeCoAlarm,
  startVirtualValve,
  startVirtualWindowCovering,
} from './virtual-devices';
import { startConfigurableLock } from './virtual-lock-devices';
import { useLoopbackMdns } from './virtual-device';
import type { VirtualNode } from './virtual-node';

type Start = (storageDir: string, port: number) => Promise<VirtualNode>;

describe('virtual test devices', () => {
  let restoreMdns: () => void;
  const directories: string[] = [];
  beforeAll(() => {
    restoreMdns = useLoopbackMdns();
    Logger.level = LogLevel.ERROR;
  });
  afterAll(() => {
    restoreMdns();
    for (const directory of directories) rmSync(directory, { recursive: true, force: true });
  });

  async function started<T extends VirtualNode>(startDevice: (storageDir: string, port: number) => Promise<T>) {
    const directory = mkdtempSync(join(tmpdir(), 'matter-virtual-'));
    directories.push(directory);
    return startDevice(directory, await freeUdpPort());
  }

  it.each<[string, Start, string, Record<string, unknown>]>([
    [
      'a lock with every option and a rechargeable battery',
      (dir, port) =>
        startConfigurableLock(dir, port, {
          unbolting: true,
          doorPositionSensor: true,
          requirePinForRemoteOperation: true,
          battery: 'rechargeable',
        }),
      'doorLock',
      { requirePinForRemoteOperation: true },
    ],
    ['a plain lock', (dir, port) => startConfigurableLock(dir, port, { battery: false }), 'doorLock', { lockState: 1 }],
    [
      'a window covering with tilt',
      (dir, port) => startVirtualWindowCovering(dir, port, { tilt: true }),
      'windowCovering',
      {},
    ],
    ['a window covering', startVirtualWindowCovering, 'windowCovering', {}],
    ['a colour light', startVirtualColorLight, 'colorControl', { colorTempPhysicalMaxMireds: 500 }],
    ['a valve', startVirtualValve, 'valveConfigurationAndControl', { levelStep: 10 }],
    ['a fan', startVirtualFan, 'fanControl', { speedMax: 10 }],
    [
      'a smoke and CO alarm',
      (dir, port) => startVirtualSmokeCoAlarm(dir, port, { battery: 'replaceable' }),
      'smokeCoAlarm',
      {},
    ],
    ['a leak detector', startVirtualLeakDetector, 'booleanState', { stateValue: false }],
    ['an air quality sensor', startVirtualAirQualitySensor, 'pm25ConcentrationMeasurement', { measuredValue: 8 }],
    ['a light sensor', startVirtualLightSensor, 'illuminanceMeasurement', {}],
    ['a pressure sensor', startVirtualPressureSensor, 'pressureMeasurement', { measuredValue: 1_013 }],
    ['a flow sensor', startVirtualFlowSensor, 'flowMeasurement', {}],
    ['a metering plug', startVirtualPowerMeter, 'electricalPowerMeasurement', { activePower: 0 }],
  ])('starts %s', async (_case, startDevice, behavior, expected) => {
    const device = await started(startDevice);
    try {
      expect(device.get(behavior)).toMatchObject(expected);
      expect(device.endpoint.number).toBe(1);
    } finally {
      await device.stop();
    }
  });

  it('lets a test change battery values', async () => {
    const lock = await started((dir, port) => startConfigurableLock(dir, port, { battery: 'rechargeable' }));
    try {
      await lock.setBattery({ batPercentRemaining: 20, batChargeState: 1, activeBatChargeFaults: [1] });
      expect(lock.get('powerSource')).toMatchObject({ batPercentRemaining: 20, batChargeState: 1 });
    } finally {
      await lock.stop();
    }
  });
});
