// What a session start or end leaves behind for the restore of a device (ATT-1761), on a real database: the flow
// writes down what it told the device while it runs, and the session decides whether that counts.
import { ResourceUsageLifecycleAttempt } from '@attraccess/database-entities';
import { FlowExecutionError } from '../../flows/errors/flow-execution.error';
import { SessionEndFailedError } from '../errors/session-end-failed.error';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';
import { registerFailedSessionEndFixture } from '../../../database/adapters/usage/lifecycle-fixtures/failed-session-end.test-fixture';
import { desiredStateStoreFor } from '../../../database/adapters/devices/desired-state-store.test-fixture';

jest.setTimeout(60_000);

type Answer = 'confirmed' | 'unreachable' | 'rejected';

describe('What sessions leave behind for the restore of a device (persistence)', () => {
  const { scope, owner, manager, endBy, unreachable } = registerFailedSessionEndFixture();
  const relay = { provider: 'fake', deviceId: 'relay' };
  const store = () => desiredStateStoreFor(scope.source);

  const write = (on: boolean, answer: Answer = 'confirmed', attemptId: string | null = null) =>
    store().add({
      ...relay,
      part: 'main',
      action: on ? 'on' : 'off',
      arguments: {},
      effects: [{ state: 'on', value: on }],
      onlyOff: false,
      refused: answer === 'rejected',
      delivered: answer === 'confirmed',
      attemptId,
      resourceId: 1,
    });
  const remembered = async () => {
    const counting = (await store().entries(relay)).filter(({ refused }) => !refused);
    const last = counting.at(-1);
    return last && { action: last.action, attemptId: last.attemptId, delivered: last.delivered };
  };
  /** The flow of a session start or end tells the relay, which answers like this; then the flow fails with `error`. */
  const flowSays = (on: boolean, answer: Answer, error?: () => Error) =>
    scope.flow.runFlow.mockImplementation(async (_resource, _trigger, _payload, _scope, { lifecycleAttemptId }) => {
      await write(on, answer, lifecycleAttemptId);
      if (error) throw error();
      return [];
    });

  /** The session did not start, and it was the flow that said so. */
  const startFails = async (options = {}) => {
    await expect(scope.usage.startSession(1, manager, options)).rejects.toThrow();
    expect(scope.flow.runFlow).toHaveBeenCalled();
    expect(await scope.source.getRepository(ResourceUsageLifecycleAttempt).count()).toBe(0);
  };

  beforeEach(() => {
    Object.assign(usageInternals(scope.usage).lifecycle, { deviceStates: store() });
  });

  it('keeps what a started and an ended session set', async () => {
    flowSays(true, 'confirmed');
    await scope.usage.startSession(1, manager, {});
    expect(await remembered()).toEqual({ action: 'on', attemptId: null, delivered: true });
    flowSays(false, 'confirmed');
    await endBy(manager);
    expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: true });
  });

  it.each(['confirmed', 'unreachable', 'rejected'] as const)(
    'goes back to what was before when a start fails (%s)',
    async (answer) => {
      await write(false);
      flowSays(true, answer, () => new FlowExecutionError('Close the door'));
      await startFails();
      expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: true });
    },
  );

  it('goes back to what was before when a takeover fails', async () => {
    await scope.seedActiveSession();
    await write(true);
    flowSays(false, 'confirmed', () => new FlowExecutionError('No'));
    await startFails({ forceTakeOver: true });
    expect(await remembered()).toEqual({ action: 'on', attemptId: null, delivered: true });
  });

  it.each(['unreachable', 'rejected'] as const)(
    'keeps "on" while a session stays open, and "off" once it ended although the device failed (%s)',
    async (answer) => {
      await scope.seedActiveSession();
      await write(true);
      flowSays(false, answer, unreachable);
      await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
      expect(await remembered()).toEqual({ action: 'on', attemptId: null, delivered: true });
      await endBy(owner);
      expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: false });
    },
  );

  it('remembers "off" after a forced end', async () => {
    const { id } = await scope.seedActiveSession();
    await write(true);
    flowSays(false, 'rejected', unreachable);
    await endBy(manager, { usageId: id, force: true });
    expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: false });
    expect(await scope.source.getRepository(ResourceUsageLifecycleAttempt).count()).toBe(0);
  });

  it('forgets what the session switched on where the stop flow did not come to, only once the session ended', async () => {
    const lamp = { ...relay, deviceId: 'lamp' };
    const lampOn = { part: 'main', action: 'on', arguments: {}, effects: [{ state: 'on', value: true }] };
    await scope.seedActiveSession();
    await write(true);
    await store().add({
      ...lamp,
      ...lampOn,
      onlyOff: false,
      refused: false,
      delivered: true,
      attemptId: null,
      resourceId: 1,
    });
    flowSays(false, 'unreachable', unreachable);
    await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
    expect(await store().entries(lamp)).toHaveLength(1);
    await endBy(owner);
    expect(await store().entries(lamp)).toEqual([
      expect.objectContaining({ onlyOff: true, effects: [{ state: 'on', value: null }] }),
    ]);
    expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: false });
  });

  it('remembers "off" when the device refused, the flow went on and the session ended as usual', async () => {
    await scope.seedActiveSession();
    await write(true);
    flowSays(false, 'rejected');
    await endBy(owner);
    expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: false });
    expect(await scope.source.getRepository(ResourceUsageLifecycleAttempt).count()).toBe(0);
  });

  it('keeps "off" when the device refused "on" and the session ended as usual', async () => {
    await scope.seedActiveSession();
    await write(false);
    flowSays(true, 'rejected');
    await endBy(owner);
    expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: true });
  });

  it.each([
    ['start', false],
    ['takeover', true],
  ])('keeps what was before when the device refused in a %s that went on', async (_, forceTakeOver) => {
    if (forceTakeOver) await scope.seedActiveSession();
    await write(true);
    flowSays(false, 'rejected');
    await scope.usage.startSession(1, manager, { forceTakeOver });
    expect(await remembered()).toEqual({ action: 'on', attemptId: null, delivered: true });
  });

  it('keeps what another flow set while a start failed', async () => {
    await write(true);
    scope.flow.runFlow.mockImplementation(async (_resource, _trigger, _payload, _scope, { lifecycleAttemptId }) => {
      await write(true, 'confirmed', lifecycleAttemptId);
      await write(false);
      throw new FlowExecutionError('No');
    });
    await startFails();
    expect(await remembered()).toEqual({ action: 'off', attemptId: null, delivered: true });
  });
});
