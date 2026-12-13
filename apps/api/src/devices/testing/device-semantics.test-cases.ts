// What the device nodes promise, whoever offers the device. Every provider runs these cases with one of its devices:
// its own source (a controller, a broker, a fake device) changes a number, gets cut off and comes back.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import type { DeviceProvider, DeviceStateRef } from '@attraccess/plugins-backend-sdk';
import { DeviceFlowRig, eventually, quiet } from './device-flow-rig.test-fixture';

export interface DeviceSemanticsHarness {
  provider: DeviceProvider;
  deviceId: string;
  /** A numeric state of the device. */
  number: DeviceStateRef;
  /** The device changes the number, as it would happen in its source. */
  report(value: number): Promise<void> | void;
  /** The source of the device can no longer be heard. */
  disconnect(): Promise<void> | void;
  /** It is back, and the number is `value` now. */
  reconnect(value: number): Promise<void> | void;
  /** The device no longer exists. */
  remove(): Promise<void> | void;
  stop?(): Promise<void> | void;
}

export function runDeviceSemantics(name: string, createHarness: () => Promise<DeviceSemanticsHarness>): void {
  describe(`device nodes with ${name}`, () => {
    let harness: DeviceSemanticsHarness;
    let rig: DeviceFlowRig;
    let device: { provider: string; deviceId: string; part: string; state: string };

    beforeEach(async () => {
      harness = await createHarness();
      rig = new DeviceFlowRig();
      rig.offer('tested', harness.provider);
      device = { provider: 'tested', deviceId: harness.deviceId, ...harness.number };
    });

    afterEach(async () => {
      await rig.stop();
      await harness.stop?.();
    });

    const changed = (settings: object) =>
      rig.addNode(ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED, { ...device, ...settings });
    const { part, state } = { part: () => device.part, state: () => device.state };
    const known = (value: number) =>
      eventually(() => {
        const model = rig.watch.model('tested', device.deviceId);
        expect(model?.reading(part(), state())).toMatchObject({ available: true, value });
      });
    const starts = (nodeId: string, values: unknown[]) =>
      eventually(() => expect(rig.startsOf(nodeId).map(({ value }) => value)).toEqual(values));
    /** The first value is known, as the baseline. */
    const startAt = async (value: number) => {
      await harness.report(value);
      await rig.start();
      await known(value);
    };

    it('starts once per crossing of a limit, and again only past the hysteresis', async () => {
      const above = changed({ startWhen: 'above', limit: 100, hysteresis: 10 });
      await startAt(50);
      for (const value of [120, 130, 95, 110, 90]) {
        await harness.report(value);
        await known(value);
      }
      await harness.report(101);
      await starts(above, [120, 101]);
      expect(rig.startsOf(above)[0]).toMatchObject({
        provider: 'tested',
        deviceId: device.deviceId,
        available: true,
        previousValue: 50,
        observation: 'live',
        stale: false,
      });
    });

    it('starts after the minimum interval for a crossing within it that still stands', async () => {
      const held = changed({ startWhen: 'above', limit: 100, minimumInterval: 1 });
      await startAt(50);
      for (const value of [120, 90, 130]) {
        await harness.report(value);
        await known(value);
      }
      // Nothing more is reported: the flow starts by itself.
      await starts(held, [120, 130]);
      expect(rig.startsOf(held)[1]).toMatchObject({ previousValue: 90, observation: 'live' });
    });

    it('adds up small changes to the minimum change', async () => {
      const any = changed({ startWhen: 'any', minimumChange: 5 });
      await startAt(10);
      for (const value of [12, 14, 15, 17]) {
        await harness.report(value);
        await known(value);
      }
      await starts(any, [15]);
    });

    it('takes the first value after an interruption as the new baseline', async () => {
      const [plain, optedIn] = [
        changed({ startWhen: 'above', limit: 100 }),
        changed({ startWhen: 'above', limit: 100, checkCurrent: true }),
      ];
      await startAt(50);
      await harness.disconnect();
      await eventually(() =>
        expect(rig.watch.model('tested', device.deviceId)?.reading(part(), state())?.available).toBe(false),
      );
      await harness.reconnect(150);
      await known(150);
      await starts(optedIn, [150]);
      expect(rig.startsOf(optedIn)[0]).toMatchObject({ observation: 'current' });
      await quiet();
      expect(rig.startsOf(plain)).toEqual([]);
    });

    it('reads the value, and never passes an older one off as it', async () => {
      rig.addNode(ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE, device);
      // A value the device is asked for is followed only where somebody looks at it.
      changed({ startWhen: 'any' });
      await startAt(50);
      await expect(rig.reads.read(device)).resolves.toMatchObject({
        available: true,
        value: 50,
        deviceId: device.deviceId,
      });
      await harness.disconnect();
      await eventually(async () => {
        const result = await rig.reads.read(device);
        expect(result).toMatchObject({ available: false, value: null });
        expect(result.reason).toBeTruthy();
      });
    });

    it('lets a wait match what becomes true, never a value from before an interruption', async () => {
      changed({ startWhen: 'any' });
      await startAt(150);
      const wait = { ...device, condition: 'above', limit: 100, timeout: 20 };
      await expect(rig.waits.wait(wait)).resolves.toMatchObject({ outcome: 'matched', value: 150 });
      await harness.disconnect();
      await eventually(() => expect(rig.watch.model('tested', device.deviceId)?.verified).toBe(false));
      const waiting = rig.waits.wait(wait);
      let over = false;
      void waiting.then(() => (over = true));
      await harness.reconnect(50);
      await known(50);
      await quiet();
      expect(over).toBe(false);
      await harness.report(120);
      await expect(waiting).resolves.toMatchObject({ outcome: 'matched', value: 120 });
    });

    it('fails a wait and a read once the device is gone, and starts nothing more', async () => {
      const any = changed({ startWhen: 'any' });
      await startAt(50);
      const waiting = rig.waits.wait({ ...device, condition: 'above', limit: 1_000, timeout: 20 });
      const failure = expect(waiting).rejects.toThrow('no longer exists');
      await harness.remove();
      await failure;
      await expect(rig.reads.read(device)).rejects.toThrow('no longer exists');
      expect(rig.startsOf(any)).toEqual([]);
    });
  });
}
