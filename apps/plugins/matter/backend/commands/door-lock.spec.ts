// A door lock end to end through the command service (ATT-1548): Lock, Unlock and Unbolt are timed invokes; Unlock
// and Unbolt need a confirmation and are refused for a lock that requires a PIN; Unbolt needs the unbolting feature.
// A lock counts as unlocked only once its LockState says so, and a command is never repeated.
import { SidecarTimeoutError } from '../client/errors';
import type { CommandRefusalReason } from '../../shared/profiles';
import { ADMIN, createMatterHarness, endpoint, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import type { ExecuteCommand } from './command.service';

const DOOR_LOCK = 0x0101;
const LOCK_STATE = 0x0000;
const REQUIRE_PIN = 0x0033;
const UNBOLTING = 1 << 12;
const LOCKED = 1;
const UNLOCKED = 2;
const UNLATCHED = 3;

function lock(features = UNBOLTING) {
  return endpoint(1, [DOOR_LOCK], {
    deviceTypes: [{ deviceTypeId: 0x000a, revision: 1 }],
    clusters: [
      {
        clusterId: DOOR_LOCK,
        role: 'server',
        revision: 7,
        featureMap: features,
        attributeIds: [LOCK_STATE, REQUIRE_PIN],
        acceptedCommandIds: [0x00, 0x01, 0x27],
      },
    ],
  });
}

type Invoke = { body: { requestId: string; commandId: number; timed?: boolean } };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('Matter door lock commands', () => {
  let h: MatterHarness;
  let device: { lockState: number; requirePin: boolean };
  let invoke: (options: Invoke) => unknown;

  const hold = () =>
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: device.lockState },
      { endpointId: 1, clusterId: DOOR_LOCK, attributeId: REQUIRE_PIN, value: device.requirePin },
    ]);

  const command = (profileCommandId: string, extra: Partial<ExecuteCommand> = {}): ExecuteCommand => ({
    commandId: uuid(1),
    nodeId: '5',
    endpointId: 1,
    profileKey: 'doorLock',
    profileCommandId,
    confirmed: true,
    origin: 'direct',
    actor: ADMIN,
    ...extra,
  });

  const refusal = (profileCommandId: string, extra: Partial<ExecuteCommand> = {}) =>
    h.commands.execute(command(profileCommandId, extra)).then(
      () => undefined,
      (error: { reason: CommandRefusalReason }) => error.reason,
    );

  const report = (lockState: number) =>
    h.commands.report({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      clusterId: DOOR_LOCK,
      attributeId: LOCK_STATE,
      value: lockState,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
    });

  const invoked = () => h.fake.sent('commands.invoke') as unknown as Invoke[];

  const settled = async (commandId = uuid(1)) => {
    for (let i = 0; i < 200 && h.commands.get(commandId)?.result === null; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await h.commands.idle();
    }
    return h.commands.get(commandId);
  };

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), lock()] })];
    device = { lockState: LOCKED, requirePin: false };
    hold();
    invoke = ({ body }) => ({
      requestId: body.requestId,
      outcome: 'accepted',
      acceptedAt: new Date().toISOString(),
      reportedAt: null,
    });
    h.fake.handlers['commands.invoke'] = (options) => invoke(options as unknown as Invoke);
    h.fake.handlers['attributes.read'] = () => ({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      observedAt: new Date().toISOString(),
      values: [{ clusterId: DOOR_LOCK, attributeId: LOCK_STATE, value: device.lockState }],
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 20, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  it('sends Lock, Unlock and Unbolt as timed invokes of their DoorLock commands', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    await h.commands.execute(command('lock', { commandId: uuid(1) }));
    await report(LOCKED);
    await h.commands.execute(command('unlock', { commandId: uuid(2) }));
    await report(UNLOCKED);
    await h.commands.execute(command('unbolt', { commandId: uuid(3) }));
    expect(invoked().map(({ body }) => [body.commandId, body.timed])).toEqual([
      [0x00, true],
      [0x01, true],
      [0x27, true],
    ]);
  });

  it('counts Unlock as done only once LockState reports unlocked', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    expect(await h.commands.execute(command('unlock'))).toMatchObject({ phase: 'accepted', result: null });
    await report(LOCKED);
    expect(h.commands.get(uuid(1))).toMatchObject({ result: null });
    await report(UNLOCKED);
    expect(h.commands.get(uuid(1))).toMatchObject({ result: 'confirmed', reportedValue: UNLOCKED });
  });

  it('accepts Unlatched or Unlocked after Unbolt', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    await h.commands.execute(command('unbolt'));
    await report(UNLATCHED);
    expect(h.commands.get(uuid(1))).toMatchObject({ result: 'confirmed' });
  });

  it('keeps the value an early report actually had: Unlocked after Unbolt, reported before the acceptance', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    invoke = ({ body }) => {
      // The lock reports before the sidecar's answer arrives.
      void report(UNLOCKED);
      return { requestId: body.requestId, outcome: 'accepted', acceptedAt: new Date().toISOString(), reportedAt: null };
    };
    expect(await h.commands.execute(command('unbolt'))).toMatchObject({ result: 'confirmed', reportedValue: UNLOCKED });
  });

  it('calls a lock that still reports locked after the window contradicted, and never sends again', async () => {
    await h.commands.execute(command('unlock'));
    expect(await settled()).toMatchObject({ result: 'contradicted' });
    expect(invoked()).toHaveLength(1);
  });

  it('ends uncertain without a retry when the answer is lost', async () => {
    invoke = () => {
      throw new SidecarTimeoutError('late');
    };
    expect(await h.commands.execute(command('unlock'))).toMatchObject({ result: 'uncertain' });
    expect(invoked()).toHaveLength(1);
  });

  it('asks to confirm Unlock and Unbolt sent directly, but not Lock', async () => {
    expect(await refusal('unlock', { confirmed: false })).toBe('confirmation_required');
    expect(await refusal('unbolt', { confirmed: false })).toBe('confirmation_required');
    expect(await refusal('lock', { confirmed: false })).toBeUndefined();
    expect(invoked()).toHaveLength(1);
  });

  it('refuses Unlock and Unbolt for a lock that requires a PIN, and still locks it', async () => {
    device.requirePin = true;
    hold();
    expect(await refusal('unlock')).toBe('pin_required');
    expect(await refusal('unbolt', { commandId: uuid(2) })).toBe('pin_required');
    expect(await refusal('lock', { commandId: uuid(3) })).toBeUndefined();
    expect(invoked().map(({ body }) => body.commandId)).toEqual([0x00]);
  });

  it('refuses Unbolt on a lock without the unbolting feature', async () => {
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), lock(0)] })];
    expect(await refusal('unbolt')).toBe('unsupported_feature');
    expect(invoked()).toHaveLength(0);
  });
});
