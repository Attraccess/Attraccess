// Sessions on a machine whose flows lock an iPad. The iPad runs the app only while somebody has it open, so a stop
// often cannot lock it: every way that can go has to leave the iPad in the state its session is in.
import { EndedDespiteDevice, FailedSessionEndAction } from '@attraccess/application-models';
import { ResourceUsage } from '@attraccess/database-entities';
import { registerIpadSessionFixture } from '../../../database/adapters/usage/lifecycle-fixtures/ipad-session.test-fixture';
import { eventually } from '../../../devices/testing/device-flow-rig.test-fixture';
import { ExternalEffectFailureError } from '../../flows/errors/external-effect-failure.error';
import { SessionEndFailedError } from '../errors/session-end-failed.error';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';
import type { SessionChangeTurns } from '../sessions/session-change-turns';

jest.setTimeout(60_000);

// Nobody has to wait the full time for an app that does not answer.
jest.mock('../../../companion/ipad-answer-time', () => ({ IPAD_ANSWER_MS: 200 }));

const NOT_OPEN = {
  code: 'ipad_app_not_open',
  en: 'Open the Attraccess app on the iPad, then try again.',
  de: 'Öffnen Sie die Attraccess-App auf dem iPad und versuchen Sie es dann erneut.',
};

describe('Sessions on a machine with an iPad (persistence)', () => {
  const {
    scope,
    owner,
    manager,
    sessions,
    setAction,
    attempts,
    failedEnds,
    maintenanceRequests,
    endBy,
    openApp,
    addFailingStepAfter,
    addFailingStepBeforeLock,
    lockOnTakeover,
    setOnFailure,
    startServer,
    locked,
    setLocked,
    removeLockStep,
    command,
  } = registerIpadSessionFixture();

  const isRunning = async (id: number) => (await sessions().findOneByOrFail({ id })).endTime === null;
  const failureOf = async (work: Promise<unknown>) => {
    const error = await work.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(SessionEndFailedError);
    return (error as SessionEndFailedError).getResponse() as { reason?: unknown; deviceName?: string };
  };

  it('unlocks the iPad for a session and locks it again when the session stops', async () => {
    await setLocked(true);
    const app = await openApp();
    expect(app.locked).toBe(true);

    const { id } = await scope.usage.startSession(1, scope.users[0], {});
    expect(app.locked).toBe(false);
    expect(await locked()).toBe(false);

    expect(await endBy(owner)).toMatchObject({ id, endTime: expect.any(Date) });
    expect(app.locked).toBe(true);
    expect(await locked()).toBe(true);
  });

  it.each([
    ['is not open', null],
    ['does not answer', 'silent' as const],
  ])('keeps the session running however often it is stopped while the app %s', async (_why, behaviour) => {
    const { id } = await scope.seedActiveSession();
    if (behaviour) await openApp(behaviour);

    for (let tries = 0; tries < 3; tries++) {
      expect(await failureOf(endBy(owner))).toMatchObject({ deviceName: 'Laser iPad', reason: NOT_OPEN });
    }

    expect(await isRunning(id)).toBe(true);
    expect(await failedEnds(id)).toBe(3);
    expect(await maintenanceRequests()).toEqual([]);
    // Row 1: the session runs, so the iPad stays open.
    expect((await openApp()).locked).toBe(false);
  });

  it('keeps a session running that should end by itself, until the app is open', async () => {
    const { id } = await scope.seedActiveSession();
    await scope.source.getRepository(ResourceUsage).update(id, { autoEndAt: new Date(Date.now() - 60_000) });

    for (let tries = 0; tries < 3; tries++) {
      await expect(scope.usage.endSessionAutomatically(1, id)).rejects.toBeInstanceOf(SessionEndFailedError);
    }
    expect(await isRunning(id)).toBe(true);

    const app = await openApp();
    expect(await scope.usage.endSessionAutomatically(1, id)).toMatchObject({ id });
    expect(app.locked).toBe(true);
  });

  it('locks the iPad on the next opening of the app after a forced end', async () => {
    await scope.seedActiveSession();
    await failureOf(endBy(owner));
    expect(await endBy(manager, { force: true })).toMatchObject({ endedDespite: EndedDespiteDevice.FORCED });
    expect(await locked()).toBe(true);
    expect((await openApp()).locked).toBe(true);
  });

  it.each([true, false])('locks the iPad after a forced end that did not get as far (app open: %s)', async (isOpen) => {
    await addFailingStepBeforeLock();
    await scope.seedActiveSession();
    const app = isOpen ? await openApp() : null;
    await failureOf(endBy(owner));
    expect(await locked()).toBe(false);
    expect(await endBy(manager, { force: true })).toMatchObject({ endedDespite: EndedDespiteDevice.FORCED });
    expect(await locked()).toBe(true);
    if (app) await eventually(() => expect(app.locked).toBe(true));
    else expect((await openApp()).locked).toBe(true);
  });

  it('keeps the session running when another device of the machine fails, however often', async () => {
    await addFailingStepAfter('lock');
    const { id } = await scope.seedActiveSession();
    await openApp();
    for (let tries = 0; tries < 3; tries++) await failureOf(endBy(owner));
    expect(await isRunning(id)).toBe(true);
    expect(await maintenanceRequests()).toEqual([]);
  });

  it('keeps the lock that a takeover asked for', async () => {
    await lockOnTakeover();
    await scope.seedActiveSession();
    const app = await openApp();
    await scope.usage.startSession(1, scope.users[1], { forceTakeOver: true });
    expect(app.locked).toBe(true);
    expect(await locked()).toBe(true);
  });

  it('locks the iPad on the next opening of the app when the step lets the session end anyway', async () => {
    await setOnFailure('log-and-continue');
    const { id } = await scope.seedActiveSession();
    await endBy(owner);
    expect(await isRunning(id)).toBe(false);
    expect((await openApp()).locked).toBe(true);
  });

  it('unlocks the iPad again at once when a later step refuses the stop', async () => {
    await addFailingStepAfter('lock');
    const { id } = await scope.seedActiveSession();
    const app = await openApp();
    await failureOf(endBy(owner));
    expect(await isRunning(id)).toBe(true);
    await eventually(() => expect(app.asked).toEqual([false, true, false]));
    expect(app.locked).toBe(false);
    expect(await locked()).toBe(false);
  });

  it('locks the iPad again when the start is refused after it was unlocked', async () => {
    await addFailingStepAfter('unlock');
    await setLocked(true);
    const app = await openApp();
    await expect(scope.usage.startSession(1, scope.users[0], {})).rejects.toThrow();
    await eventually(() => expect(app.asked).toEqual([true, false, true]));
    expect(app.locked).toBe(true);
    expect(await locked()).toBe(true);
  });

  it('starts no session while the iPad cannot be unlocked, and leaves it locked', async () => {
    await setLocked(true);
    await expect(scope.usage.startSession(1, scope.users[0], {})).rejects.toMatchObject({
      failure: { reason: NOT_OPEN },
    });
    expect((await openApp()).locked).toBe(true);
  });

  it('unlocks an iPad that locks only after nobody waited for it any more', async () => {
    await scope.seedActiveSession();
    const app = await openApp('silent');
    await failureOf(endBy(owner));
    await eventually(() => expect(app.asked).toEqual([false, true, false]));
  });

  it('remembers a lock and an unlock outside of a session change', async () => {
    await command(true);
    const app = await openApp();
    expect(app.locked).toBe(true);
    app.close();
    await command(false);
    expect((await openApp()).locked).toBe(false);
  });

  it('says that the iPad is not set up for locking when iPadOS refuses', async () => {
    const { id } = await scope.seedActiveSession();
    await openApp('not-permitted');
    for (let tries = 0; tries < 3; tries++) {
      expect(await failureOf(endBy(owner))).toMatchObject({ reason: { code: 'ipad_lock_not_permitted' } });
    }
    expect(await isRunning(id)).toBe(true);
    expect(await locked()).toBe(false);
  });

  it('unlocks the iPad after a crash during a stop, once the session goes on', async () => {
    const { id } = await scope.seedActiveSession();
    const app = await openApp();
    // The server dies after the iPad was locked and before the session ended.
    const { lifecycle } = usageInternals(scope.usage);
    const lastReading = jest.spyOn(lifecycle, 'collectFinal').mockReturnValue(new Promise<never>(() => undefined));
    void endBy(owner);
    await eventually(() => expect(lastReading).toHaveBeenCalled());
    expect(app.locked).toBe(true);
    expect(await attempts()).toBe(1);

    // This process still works on the stop; after a restart nobody does.
    const { coordination } = Reflect.get(lifecycle, 'turns') as SessionChangeTurns;
    jest.spyOn(coordination, 'findGone').mockImplementation(async (ids) => new Set(ids));
    startServer();
    const reopened = await openApp();
    expect(reopened.locked).toBe(true);
    await scope.usage.recoverInterruptedLifecycles();
    await eventually(() => expect(reopened.locked).toBe(false));
    expect(await isRunning(id)).toBe(true);
    expect(await locked()).toBe(false);
  });

  it('uses the stored choice again once no stop locks an iPad any more', async () => {
    await setAction(FailedSessionEndAction.REQUEST_MAINTENANCE);
    await removeLockStep();
    await scope.seedActiveSession();
    scope.flow.runFlow.mockRejectedValue(new ExternalEffectFailureError('offline', new Error('offline')));
    await failureOf(endBy(owner));
    expect(await endBy(owner)).toMatchObject({ endedDespite: EndedDespiteDevice.MAINTENANCE_REQUESTED });
  });
});
