import { eventEnvelopeSchema, type EventEnvelope } from '@attraccess/matter-contract';
import { Logger, LogLevel } from '@matter/main';
import { DoorLock, FanControl } from '@matter/main/clusters';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMatterPlatform, type MatterPlatform } from './matter-platform';
import { expectOk } from './testing/expect-ok';
import { http, REAL_CONTROLLER_DEADLINE_MS, startSidecar, validHeaders, type JsonBody } from './testing/harness';
import { freeUdpPort } from './testing/ports';
import { StorageOwner } from './testing/storage-owner';
import { commissionVirtualDevice, onlinePeer, useLoopbackMdns } from './testing/virtual-device';
import { startVirtualFan } from './testing/virtual-devices';
import { startConfigurableLock } from './testing/virtual-lock-devices';
import type { VirtualNode } from './testing/virtual-node';

const DOOR_LOCK = 0x0101;
const LOCK_DOOR = 0x00;
const UNLOCK_DOOR = 0x01;
const UNBOLT_DOOR = 0x27;
const FAN_CONTROL = 0x0202;
const FAN_MODE = 0x0000;
const PERCENT_SETTING = 0x0002;
const PERCENT_CURRENT = 0x0003;

describe('timed invokes and attribute writes (real matter.js controller and virtual devices)', () => {
  let restoreMdns: () => void;
  beforeAll(() => {
    restoreMdns = useLoopbackMdns();
    Logger.level = LogLevel.ERROR;
  });
  afterAll(() => restoreMdns());

  const directories: string[] = [];
  const stoppers: (() => Promise<unknown>)[] = [];
  const tmp = () => {
    const directory = mkdtempSync(join(tmpdir(), 'matter-timed-'));
    directories.push(directory);
    return directory;
  };
  afterEach(async () => {
    for (const stop of stoppers.splice(0).reverse()) await stop().catch(() => undefined);
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  async function setup(start: (storageDir: string, port: number) => Promise<VirtualNode>) {
    let platform: MatterPlatform | undefined;
    const sidecar = await startSidecar(
      { requestDeadlineMs: REAL_CONTROLLER_DEADLINE_MS },
      { loadPlatform: async (context) => (platform = await loadMatterPlatform(context)) },
    );
    stoppers.push(() => sidecar.stop());
    await StorageOwner.attach(sidecar.port);
    const events: EventEnvelope[] = [];
    sidecar.sidecar.stream.subscribe((event) => events.push(event));
    const call = (path: string, body: unknown) =>
      http(sidecar.port, 'POST', path, {
        headers: { ...validHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const device = await start(tmp(), await freeUdpPort());
    stoppers.push(() => device.stop());
    expectOk(sidecar, await call('/v1/fabric', { label: 'Attraccess' }));
    const controller = platform?.fabric?.controller;
    if (!controller) throw new Error('the controller is not running');
    const nodeId = await commissionVirtualDevice(controller, device);
    await onlinePeer(controller, nodeId, 60_000);
    await waitFor(
      () =>
        events.find((event) => event.type === 'subscription.report' && (event.payload as JsonBody).subscriptionActive),
      'the subscription',
    );
    const invoke = (clusterId: number, commandId: number, extra: Record<string, unknown> = {}) =>
      call(`/v1/nodes/${nodeId}/commands`, {
        requestId: randomUUID(),
        endpointId: 1,
        clusterId,
        commandId,
        payload: {},
        ...extra,
      });
    const write = (attributeId: number, value: unknown, extra: Record<string, unknown> = {}) =>
      call(`/v1/nodes/${nodeId}/attributes/write`, {
        requestId: randomUUID(),
        endpointId: 1,
        clusterId: FAN_CONTROL,
        attributeId,
        value,
        ...extra,
      });
    const reported = (clusterId: number, attributeId: number, value: unknown) =>
      waitFor(
        () =>
          events.find((event) => {
            const payload = event.payload as JsonBody;
            return (
              event.type === 'device.state' &&
              payload.source === 'subscription_report' &&
              payload.clusterId === clusterId &&
              payload.attributeId === attributeId &&
              payload.value === value
            );
          }),
        `cluster ${clusterId} attribute ${attributeId} reported as ${String(value)}`,
      );
    const outcomes = (requestId: string) =>
      events.filter((event) => event.type === 'command.outcome' && (event.payload as JsonBody).requestId === requestId);
    return { sidecar, device, nodeId, invoke, write, reported, outcomes };
  }

  async function waitFor<T>(find: () => T | undefined, what: string, timeoutMs = 30_000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = find();
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  it('locks, unlocks and unbolts a lock with timed invokes', async () => {
    const { sidecar, device, invoke, reported } = await setup((dir, port) =>
      startConfigurableLock(dir, port, { unbolting: true, doorPositionSensor: true }),
    );
    const lockState = () => device.get('doorLock').lockState;

    // Lock, Unlock and UnboltDoor need a timed interaction: without one the lock answers NEEDS_TIMED_INTERACTION.
    expect(expectOk(sidecar, await invoke(DOOR_LOCK, UNLOCK_DOOR))).toMatchObject({ outcome: 'accepted' });
    expect(lockState()).toBe(DoorLock.LockState.Unlocked);
    await reported(DOOR_LOCK, 0x0000, DoorLock.LockState.Unlocked);

    expect(expectOk(sidecar, await invoke(DOOR_LOCK, LOCK_DOOR, { timed: true }))).toMatchObject({
      outcome: 'accepted',
    });
    expect(lockState()).toBe(DoorLock.LockState.Locked);

    expect(expectOk(sidecar, await invoke(DOOR_LOCK, UNBOLT_DOOR))).toMatchObject({ outcome: 'accepted' });
    expect(lockState()).toBe(DoorLock.LockState.Unlocked);
    await reported(DOOR_LOCK, 0x0000, DoorLock.LockState.Unlocked);
  });

  it('refuses a remote lock operation without a PIN when the lock requires one', async () => {
    const { sidecar, device, invoke } = await setup((dir, port) =>
      startConfigurableLock(dir, port, { requirePinForRemoteOperation: true, battery: 'rechargeable' }),
    );
    expect(expectOk(sidecar, await invoke(DOOR_LOCK, UNLOCK_DOOR))).toMatchObject({
      outcome: 'failed',
      failureCode: 'FAILURE',
    });
    expect(device.get('doorLock').lockState).toBe(DoorLock.LockState.Locked);
  });

  it('writes fan attributes once per request ID and sees them reported back', async () => {
    const { sidecar, device, nodeId, write, reported, outcomes } = await setup(startVirtualFan);

    const requestId = randomUUID();
    const high = expectOk(sidecar, await write(FAN_MODE, FanControl.FanMode.High, { requestId }));
    expect(high).toMatchObject({ requestId, outcome: 'accepted', reportedAt: null });
    expect(high.acceptedAt).not.toBeNull();
    expect(device.get('fanControl').fanMode).toBe(FanControl.FanMode.High);
    await reported(FAN_CONTROL, FAN_MODE, FanControl.FanMode.High);
    // A repeat answers from the first write and writes nothing; the same ID for another value is never sent.
    expect(expectOk(sidecar, await write(FAN_MODE, FanControl.FanMode.High, { requestId }))).toEqual(high);
    expect(expectOk(sidecar, await write(FAN_MODE, FanControl.FanMode.Low, { requestId }))).toMatchObject({
      outcome: 'failed',
      failureCode: 'not_sent',
    });
    expect(device.get('fanControl').fanMode).toBe(FanControl.FanMode.High);
    const published = outcomes(requestId);
    expect(published).toHaveLength(1);
    expect(published[0].payload).toMatchObject({ nodeId, endpointId: 1, outcome: 'accepted' });
    expect(eventEnvelopeSchema.safeParse(published[0]).success).toBe(true);

    expect(expectOk(sidecar, await write(PERCENT_SETTING, 40, { timed: true }))).toMatchObject({
      outcome: 'accepted',
    });
    expect(device.get('fanControl').percentSetting).toBe(40);
    await reported(FAN_CONTROL, PERCENT_SETTING, 40);

    // The device refuses a read-only attribute; a value of the wrong type never leaves the sidecar.
    expect(expectOk(sidecar, await write(PERCENT_CURRENT, 10))).toMatchObject({
      outcome: 'failed',
      failureCode: 'UNSUPPORTED_WRITE',
    });
    for (const attempt of [
      await write(PERCENT_SETTING, 'forty'),
      await write(0x7f, 1),
      await write(FAN_MODE, 1, { endpointId: 9 }),
    ]) {
      expect(attempt.body).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    }
  });
});
