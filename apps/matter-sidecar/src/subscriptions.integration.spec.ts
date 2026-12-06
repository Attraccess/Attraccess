import { eventEnvelopeSchema, type EventEnvelope } from '@attraccess/matter-contract';
import { DoorLock } from '@matter/main/clusters';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMatterPlatform, type MatterPlatform } from './matter-platform';
import { expectOk } from './testing/expect-ok';
import { http, REAL_CONTROLLER_DEADLINE_MS, startSidecar, validHeaders, type JsonBody } from './testing/harness';
import { freeUdpPort } from './testing/ports';
import { StorageOwner } from './testing/storage-owner';
import { commissionVirtualDevice, startVirtualLock, useLoopbackMdns } from './testing/virtual-device';

const DOOR_LOCK = 0x0101;
const POWER_SOURCE = 0x002f;
const LOCK_OPERATION = 0x02;
const DOOR_LOCK_ALARM = 0x00;

// The lock and the sidecar's controller run in this process and find each other over mDNS on the loopback interface.
describe('managed subscriptions (real matter.js controller and virtual door lock)', () => {
  let restoreMdns: () => void;
  beforeAll(() => {
    restoreMdns = useLoopbackMdns();
  });
  afterAll(() => restoreMdns());

  const directories: string[] = [];
  const stoppers: (() => Promise<unknown>)[] = [];
  const tmp = () => {
    const directory = mkdtempSync(join(tmpdir(), 'matter-subscriptions-'));
    directories.push(directory);
    return directory;
  };
  afterEach(async () => {
    for (const stop of stoppers.splice(0).reverse()) await stop().catch(() => undefined);
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  async function waitFor<T>(find: () => T | undefined, what: string, timeoutMs = 60_000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = find();
      if (found !== undefined) return found;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  async function setup() {
    let platform: MatterPlatform | undefined;
    const sidecar = await startSidecar(
      { requestDeadlineMs: REAL_CONTROLLER_DEADLINE_MS },
      { loadPlatform: async (context) => (platform = await loadMatterPlatform(context)) },
    );
    stoppers.push(() => sidecar.stop());
    const storage = await StorageOwner.attach(sidecar.port);
    const events: EventEnvelope[] = [];
    sidecar.sidecar.stream.subscribe((event) => events.push(event));
    const call = (method: string, path: string, body?: unknown) =>
      http(sidecar.port, method, path, {
        headers: { ...validHeaders(), 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const lock = await startVirtualLock(tmp(), await freeUdpPort());
    stoppers.push(() => lock.stop());
    const fabric = expectOk(sidecar, await call('POST', '/v1/fabric', { label: 'Attraccess' }));
    const controller = platform?.fabric?.controller;
    if (!controller) throw new Error('the controller is not running');
    const nodeId = await commissionVirtualDevice(controller, lock);
    const ofNode = (type: string) =>
      events.filter((event) => event.type === type && (event.payload as JsonBody).nodeId === nodeId);
    await waitFor(
      () => ofNode('subscription.report').find((event) => (event.payload as JsonBody).subscriptionActive === true),
      'the subscription to become active',
    );
    return { sidecar, storage, call, lock, nodeId, fabricId: fabric.fabricId as string, events, ofNode };
  }

  it('reports health, priming values, live state, live events and serves snapshots and recovery reads', async () => {
    const { sidecar, call, lock, nodeId, fabricId, events, ofNode } = await setup();
    // Every published event satisfies the contract the plugin validates against.
    for (const event of events) expect(eventEnvelopeSchema.safeParse(event).success).toBe(true);

    const active = ofNode('subscription.report')
      .map((event) => event.payload as JsonBody)
      .find((health) => health.subscriptionActive);
    expect(active).toMatchObject({ fabricId, nodeId, connectionState: 'connected', reason: expect.any(String) });
    expect(active?.maxIntervalSec).toBeGreaterThanOrEqual(1);

    // The values the first report delivered are marked as priming: they are not changes anyone watched happen.
    const primed = ofNode('device.state').find(
      (event) => (event.payload as JsonBody).clusterId === DOOR_LOCK && (event.payload as JsonBody).attributeId === 0,
    );
    expect(primed?.payload).toMatchObject({
      value: DoorLock.LockState.Locked,
      priming: true,
      device: { uniqueId: 'virtual-lock-1', nodeLabel: 'Virtual lock', productName: 'Virtual lock' },
    });

    // A live change is reported once the subscription is active: not priming, with the negotiated interval.
    const before = events.length;
    await lock.setLockState(DoorLock.LockState.Unlocked);
    const live = await waitFor(
      () =>
        events
          .slice(before)
          .find(
            (event) =>
              event.type === 'device.state' &&
              (event.payload as JsonBody).clusterId === DOOR_LOCK &&
              (event.payload as JsonBody).attributeId === 0,
          ),
      'the lock state report',
    );
    expect(live.payload).toMatchObject({
      fabricId,
      nodeId,
      endpointId: 1,
      value: DoorLock.LockState.Unlocked,
      source: 'subscription_report',
    });
    expect((live.payload as JsonBody).priming).toBeUndefined();

    await lock.emitLockOperation(DoorLock.LockOperationType.Unlock, DoorLock.OperationSource.Keypad);
    const operation = await waitFor(
      () =>
        ofNode('device.event').find(
          (event) =>
            (event.payload as JsonBody).clusterId === DOOR_LOCK &&
            (event.payload as JsonBody).eventId === LOCK_OPERATION,
        ),
      'the lock operation event',
    );
    expect(operation.payload).toMatchObject({
      fabricId,
      nodeId,
      endpointId: 1,
      priority: 'critical',
      source: 'subscription',
      data: { lockOperationType: DoorLock.LockOperationType.Unlock, operationSource: DoorLock.OperationSource.Keypad },
    });
    expect((operation.payload as JsonBody).eventNumber).toMatch(/^[0-9]+$/);
    await lock.emitAlarm(DoorLock.AlarmCode.WrongCodeEntryLimit);
    await waitFor(
      () => ofNode('device.event').find((event) => (event.payload as JsonBody).eventId === DOOR_LOCK_ALARM),
      'the alarm event',
    );

    // The snapshot holds the profile clusters, the battery and the health.
    const snapshot = expectOk(sidecar, await call('GET', `/v1/nodes/${nodeId}/state`));
    expect(snapshot).toMatchObject({ fabricId, nodeId, truncated: false, health: { subscriptionActive: true } });
    const value = (clusterId: number, attributeId: number) =>
      snapshot.attributes.find(
        (entry: JsonBody) =>
          entry.clusterId === clusterId && entry.attributeId === attributeId && entry.endpointId === 1,
      )?.value;
    expect(value(DOOR_LOCK, 0)).toBe(DoorLock.LockState.Unlocked);
    expect(value(POWER_SOURCE, 0x0c)).toBe(180);
    // Global attributes are not device state.
    expect(snapshot.attributes.some((entry: JsonBody) => entry.attributeId >= 0xfff8)).toBe(false);
    const bulk = expectOk(sidecar, await call('GET', '/v1/state'));
    expect(bulk).toMatchObject({ fabricId });
    expect(bulk.nodes.map((node: JsonBody) => node.nodeId)).toEqual([nodeId]);
    const status = expectOk(sidecar, await call('GET', '/v1/subscriptions'));
    expect(status).toMatchObject({ managed: true, fabricId, nodes: [{ nodeId, subscriptionActive: true }] });

    // Recovery reads from an event number; everything the device still holds comes back flagged as read.
    const eventNumber = BigInt((operation.payload as JsonBody).eventNumber);
    const read = expectOk(
      sidecar,
      await call('POST', `/v1/nodes/${nodeId}/events/read`, { eventMin: eventNumber.toString(), deadlineMs: 10_000 }),
    );
    expect(read).toMatchObject({ fabricId, nodeId, status: 'complete', reason: null, hasMore: false });
    expect(read.oldestEventNumber).toBe(eventNumber.toString());
    expect(read.events.map((event: JsonBody) => event.source)).toEqual(read.events.map(() => 'read'));
    expect(read.events.some((event: JsonBody) => event.eventId === DOOR_LOCK_ALARM)).toBe(true);

    // The managed subscriptions cannot be created or deleted by hand.
    expect((await call('POST', '/v1/subscriptions', {})).status).toBe(400);
    const create = await call('POST', '/v1/subscriptions', {
      nodeId,
      minIntervalSec: 0,
      maxIntervalSec: 60,
    });
    expect(create.status).toBe(501);
    expect(create.body.error).toMatchObject({
      code: 'unsupported_capability',
      details: { family: 'subscriptions', operation: 'subscriptions.create' },
    });
    // The family is available, so the message names the operation rather than calling the capability unavailable.
    expect(create.body.error.message).toContain('"subscriptions.create" operation');
  }, 180_000);

  it('reports a jammed lock as faulted, keeps the fault in the storage across a pause and clears it', async () => {
    const { sidecar, storage, call, lock, nodeId, ofNode } = await setup();
    const reports = () => ofNode('subscription.report').map((event) => event.payload as JsonBody);
    const storedFault = () => storage.backend.get(['attraccess', 'fault'], nodeId);
    expect(reports().at(-1)).toMatchObject({ state: 'reachable', fault: null });

    await lock.emitAlarm(DoorLock.AlarmCode.LockJammed);
    const faulted = await waitFor(() => reports().find((report) => report.state === 'faulted'), 'the faulted report');

    expect(faulted).toMatchObject({ fault: 'lock_jammed', device: { uniqueId: 'virtual-lock-1' } });
    await storage.until(() => storage.backend.entries.has('attraccess.fault'));
    expect(await storedFault()).toBe(JSON.stringify('lock_jammed'));
    await storage.detach();

    const again = await StorageOwner.attach(sidecar.port, { backend: storage.backend });
    const health = async () => expectOk(sidecar, await call('GET', `/v1/nodes/${nodeId}/state`)).health;
    expect(await health()).toMatchObject({ state: 'faulted', fault: 'lock_jammed' });

    const deadline = Date.now() + 60_000;
    while ((await health()).subscriptionActive !== true) {
      if (Date.now() > deadline) throw new Error('timed out waiting for the subscription to resume');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const before = reports().length;
    await lock.emitLockOperation(DoorLock.LockOperationType.Unlock, DoorLock.OperationSource.Manual);
    const cleared = await waitFor(
      () =>
        reports()
          .slice(before)
          .find((report) => report.fault === null),
      'the cleared fault',
    );
    expect(cleared.state).toBe('reachable');
    await again.until(() => !again.backend.entries.has('attraccess.fault'));
  }, 180_000);

  it('re-establishes the subscription after the device restarts with the same storage and reports its start-up', async () => {
    const { lock, ofNode } = await setup();
    await lock.stop();
    const restarted = await startVirtualLock(lock.storageDir, lock.port, {
      passcode: lock.passcode,
      discriminator: lock.discriminator,
    });
    stoppers.push(() => restarted.stop());
    const startUp = await waitFor(
      () =>
        ofNode('device.event').find(
          (event) => (event.payload as JsonBody).clusterId === 0x28 && (event.payload as JsonBody).eventId === 0,
        ),
      'the start-up event',
      150_000,
    );
    expect(startUp.payload).toMatchObject({ source: 'subscription' });
    await waitFor(
      () => ofNode('subscription.report').find((event) => (event.payload as JsonBody).reason === 'node_restarted'),
      'the restart health report',
    );
  }, 240_000);

  it('answers an event read for a device that is gone within its deadline, without inventing events', async () => {
    const { sidecar, call, lock, nodeId } = await setup();
    await lock.stop();
    const started = Date.now();
    const read = expectOk(
      sidecar,
      await call('POST', `/v1/nodes/${nodeId}/events/read`, { eventMin: '0', deadlineMs: 3_000 }),
    );
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(read).toMatchObject({ status: 'unavailable', events: [], oldestEventNumber: null });
    expect(['unreachable', 'timeout', 'asleep']).toContain(read.reason);
  }, 180_000);
});
