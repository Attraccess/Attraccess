// A door lock's state on the device API (ATT-1548): jammed, asleep and offline are each their own condition, a
// jammed lock is an alarm, and a change Attraccess did not ask for reads "external" (R6): only a lock command of the
// same endpoint that asked for the reported state counts as Attraccess's.
import type { ExecuteCommand } from '../commands/command.service';
import {
  ADMIN,
  createMatterHarness,
  endpoint,
  FABRIC_ID,
  health,
  node,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';

const DOOR_LOCK = 0x0101;
const LOCK_STATE = 0x0000;
const DOOR_STATE = 0x0003;

const lock = (endpointId = 1) =>
  endpoint(endpointId, [DOOR_LOCK], {
    deviceTypes: [{ deviceTypeId: 0x000a, revision: 1 }],
    clusters: [
      {
        clusterId: DOOR_LOCK,
        role: 'server',
        revision: 7,
        featureMap: 1 << 5,
        attributeIds: [LOCK_STATE, DOOR_STATE],
        acceptedCommandIds: [0x00, 0x01],
      },
    ],
  });

describe('Matter door lock state', () => {
  let h: MatterHarness;
  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), lock()] })];
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 1 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 1 },
    ]);
    h.fake.handlers['commands.invoke'] = (options) => ({
      requestId: (options as { body?: { requestId?: string } }).body?.requestId,
      outcome: 'accepted',
      acceptedAt: new Date().toISOString(),
      reportedAt: null,
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 10_000, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  let eventNumber = 0;
  /** A live LockState report through the event stream. */
  const report = async (value: number, endpointId = 1, observedAt = new Date().toISOString()) => {
    h.fake.emit('device.state', {
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId,
      clusterId: DOOR_LOCK,
      attributeId: LOCK_STATE,
      value,
      observedAt,
      source: 'subscription_report',
    });
    await h.ingestion.idle();
  };
  /** A live DoorLock event through the event stream. */
  const lockEvent = async (eventId: number, data: Record<string, unknown>) => {
    eventNumber += 1;
    h.fake.emit('device.event', {
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId: 1,
      clusterId: DOOR_LOCK,
      eventId,
      eventNumber: String(eventNumber),
      priority: 'critical',
      deviceTimestamp: null,
      systemTimestampMs: 1_000,
      receivedAt: new Date().toISOString(),
      data,
      source: 'subscription',
    });
    await h.ingestion.idle();
  };
  const command = (profileCommandId: string, n: number, endpointId = 1): ExecuteCommand => ({
    commandId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    nodeId: '5',
    endpointId,
    profileKey: 'doorLock',
    profileCommandId,
    confirmed: true,
    origin: 'direct',
    actor: ADMIN,
  });
  const lockStateAudits = () => h.entries().filter((entry) => entry.action === 'matter.lock_state_changed');

  const values = async () => {
    const view = await h.state.read('5', 1);
    const doorLock = view.capabilities.find((capability) => capability.key === 'doorLock');
    return Object.fromEntries(
      (doorLock?.values ?? []).map((value) => [
        value.key,
        { value: value.value, alarm: value.alarm, attention: value.attention },
      ]),
    );
  };

  it('reads a reachable, closed and locked lock as ok', async () => {
    expect(await values()).toMatchObject({
      lockState: { value: 'locked', alarm: false },
      condition: { value: 'ok', alarm: false, attention: false },
      doorState: { value: 'closed' },
    });
  });

  it('calls a jammed door an alarm', async () => {
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 0 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 2 },
    ]);
    expect(await values()).toMatchObject({
      condition: { value: 'jammed', alarm: true },
      doorState: { value: 'jammed', alarm: true },
      lockState: { value: 'notFullyLocked', attention: true },
    });
  });

  it('calls a lock jammed when the sidecar reports its jam as the node fault, not offline', async () => {
    h.fake.health.set('5', health('5', { state: 'faulted' }));
    expect((await values()).condition).toEqual({ value: 'jammed', alarm: true, attention: false });
    const view = await h.state.read('5', 1);
    const commands = view.capabilities.find((capability) => capability.key === 'doorLock')?.commands ?? [];
    // Its commands say why they are unavailable: a fault, not an unreachable device.
    expect(Object.fromEntries(commands.map((command) => [command.id, command.reason]))).toMatchObject({
      lock: 'faulted',
      unlock: 'faulted',
    });
  });

  it.each([
    ['sleeping', 'asleep'],
    ['unreachable', 'offline'],
    ['stale', 'offline'],
  ] as const)('calls a %s lock %s, whatever it last reported', async (state, condition) => {
    h.fake.health.set('5', health('5', { state }));
    expect((await values()).condition).toEqual({ value: condition, alarm: false, attention: true });
  });

  it('marks a change Attraccess did not ask for as external', async () => {
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 2 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 1 },
    ]);
    // A report of the state it had, then the change: only a change is someone's doing.
    for (const value of [1, 2]) {
      h.fake.emit('device.state', {
        fabricId: FABRIC_ID,
        nodeId: '5',
        endpointId: 1,
        clusterId: DOOR_LOCK,
        attributeId: LOCK_STATE,
        value,
        observedAt: new Date().toISOString(),
        source: 'subscription_report',
      });
      await h.ingestion.idle();
    }
    expect(await values()).toMatchObject({
      lockState: { value: 'unlocked' },
      lastChange: { value: 'external', attention: true },
    });
  });

  it('credits a change to Attraccess only when its command on that endpoint asked for the reported state', async () => {
    await report(1);
    await h.commands.execute(command('unlock', 1));
    await report(2);
    expect((await values()).lastChange).toMatchObject({ value: 'attraccess' });
    expect(lockStateAudits()).toHaveLength(0);
  });

  it('calls a change Attraccess asked the opposite of external, and records it', async () => {
    await report(2);
    await h.commands.execute(command('lock', 1));
    // Someone unlocks it again before the lock reports locked: not Attraccess's doing.
    await report(1);
    await report(2);
    expect((await values()).lastChange).toMatchObject({ value: 'external' });
    expect(lockStateAudits()).toHaveLength(1);
    expect(lockStateAudits()[0].details).toMatchObject({ category: 'security', lockState: 2, previousLockState: 1 });
  });

  it('does not count a command of another endpoint', async () => {
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), lock(1), lock(2)] })];
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 1 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 1 },
      { endpointId: 2, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 1 },
      { endpointId: 2, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 1 },
    ]);
    await report(1);
    await h.commands.execute(command('unlock', 1, 2));
    await report(2);
    expect((await values()).lastChange).toMatchObject({ value: 'external' });
    expect(lockStateAudits()).toHaveLength(1);
  });

  describe('a later change of the value Attraccess asked for (R6)', () => {
    const t0 = Date.now();
    /** The device's time of a report, seconds after t0: all within the window after the command. */
    const at = (seconds: number) => new Date(t0 + seconds * 1_000).toISOString();

    it('is external after Attraccess confirmed its own change', async () => {
      await report(1, 1, at(0));
      const unlock = command('unlock', 1);
      await h.commands.execute(unlock);
      // Confirmed by its report: Attraccess's change.
      await report(2, 1, at(2));
      expect(h.commands.get(unlock.commandId)).toMatchObject({ result: 'confirmed' });
      expect((await values()).lastChange).toMatchObject({ value: 'attraccess' });
      expect(lockStateAudits()).toHaveLength(0);
      // Locked by hand, then unlocked from the lock maker's app: both someone else's.
      await report(1, 1, at(40));
      expect((await values()).lastChange).toMatchObject({ value: 'external' });
      await report(2, 1, at(70));
      expect((await values()).lastChange).toMatchObject({ value: 'external' });
      expect(lockStateAudits().map((entry) => entry.details)).toEqual([
        expect.objectContaining({ lockState: 1, previousLockState: 2 }),
        expect.objectContaining({ lockState: 2, previousLockState: 1 }),
      ]);
    });

    it('credits an uncertain command with the first change after it only', async () => {
      h.fake.handlers['commands.invoke'] = (options) => ({
        requestId: (options as { body?: { requestId?: string } }).body?.requestId,
        outcome: 'uncertain',
        acceptedAt: null,
        reportedAt: null,
      });
      await report(1, 1, at(0));
      const unlock = command('unlock', 1);
      await h.commands.execute(unlock);
      expect(h.commands.get(unlock.commandId)).toMatchObject({ result: 'uncertain' });
      // A late report of what it asked for: its doing after all.
      await report(2, 1, at(5));
      expect((await values()).lastChange).toMatchObject({ value: 'attraccess' });
      await report(1, 1, at(40));
      await report(2, 1, at(70));
      expect((await values()).lastChange).toMatchObject({ value: 'external' });
      expect(lockStateAudits()).toHaveLength(2);
    });
  });

  it('keeps a lock event that says who operated it over the report of the same change', async () => {
    await report(1);
    await h.commands.execute(command('unlock', 1));
    // Unlocked at the keypad while Attraccess's unlock was on its way: the event says so for sure.
    await lockEvent(2, { lockOperationType: 1, operationSource: 3, userIndex: 1, fabricIndex: null });
    await report(2);
    expect((await values()).lastChange).toMatchObject({ value: 'external' });
  });

  it('shows a LockJammed alarm as jammed until the lock next operates, and who operated it', async () => {
    await lockEvent(0, { alarmCode: 0 });
    expect(await values()).toMatchObject({
      condition: { value: 'jammed', alarm: true },
      lastAlarm: { value: 'lockJammed', alarm: true },
    });
    // Unlocked at the keypad: the alarm clears, and the change is external.
    await lockEvent(2, { lockOperationType: 1, operationSource: 3, userIndex: 1, fabricIndex: null });
    const after = await values();
    expect(after.condition).toMatchObject({ value: 'ok', alarm: false });
    expect(after.lastAlarm.value).toBeNull();
    expect(after.lastChange).toMatchObject({ value: 'external' });
  });

  it('calls other lock alarms attention, not an alarm', async () => {
    await lockEvent(0, { alarmCode: 6 });
    expect((await values()).lastAlarm).toEqual({ value: 'doorForcedOpen', alarm: false, attention: true });
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: 1 },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: DOOR_STATE, value: 3 },
    ]);
    expect((await values()).doorState).toEqual({ value: 'forcedOpen', alarm: false, attention: true });
  });

  it('refuses commands to a jammed lock with its own reason', async () => {
    h.fake.health.set('5', health('5', { state: 'faulted' }));
    const reason = await h.commands.execute(command('lock', 1)).then(
      () => undefined,
      (error: { reason: string; message: string }) => [error.reason, error.message],
    );
    expect(reason).toEqual([
      'device_faulted',
      'The device reports a fault (a lock is jammed) and takes no commands until it is cleared at the device.',
    ]);
  });
});
