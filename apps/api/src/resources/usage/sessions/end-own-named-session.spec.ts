import type { UsageSessionUser } from '@attraccess/application-models';

import { LifecycleInProgressError } from '../errors/lifecycle-in-progress.error';
import { NamedSessionNotActiveError } from '../errors/named-session-not-active.error';
import { OwnSessionAlreadyEndedError } from '../errors/own-session-already-ended.error';
import { ProjectSwitchPendingError } from '../errors/project-switch-pending.error';

import { arrangeIntroducedUser, InMemoryUsageScope, runningSession } from './fixtures/arrangements.test-fixture';

/** ATT-1450: a reader stop names the card holder's own session that ran when End was tapped. */
describe('UsageSessionEnds: a stop that names the own session (followOwnSessionWithinMs)', () => {
  let scope: InMemoryUsageScope;
  let owner: UsageSessionUser;
  const reader = { followOwnSessionWithinMs: 0 };

  beforeEach(async () => {
    ({ scope, user: owner } = await arrangeIntroducedUser({ maxParallelSessions: 3 }));
  });

  const endedSession = (id: number, fields: { userId?: number; previousUsageId?: number } = {}) =>
    scope.store.addSession({ id, resourceId: 1, userId: owner.id, endTime: new Date(Date.now() - 1000), ...fields });

  it('ends the named session', async () => {
    runningSession(scope, { id: 1, userId: owner.id });

    await expect(scope.service.endSession(1, owner, { usageId: 1 }, reader)).resolves.toMatchObject({ id: 1 });
    expect(scope.store.sessionById(1)?.endTime).toBeInstanceOf(Date);
  });

  it('ends nothing when the named session ended and a newer one of the same user runs', async () => {
    endedSession(1);
    runningSession(scope, { id: 2, userId: owner.id });

    await expect(scope.service.endSession(1, owner, { usageId: 1 }, reader)).rejects.toBeInstanceOf(
      OwnSessionAlreadyEndedError,
    );
    expect(scope.store.sessionById(2)?.endTime).toBeNull();
  });

  it('keeps the old answer text for an ended own session', async () => {
    endedSession(1);

    const refused = scope.service.endSession(1, owner, { usageId: 1 }, reader);
    await expect(refused).rejects.toThrow('No active session found');
    await expect(refused).rejects.toMatchObject({ response: { code: 'SESSION_ALREADY_ENDED' } });
  });

  it('ends the continuation of a session whose project was switched since', async () => {
    endedSession(1);
    endedSession(2, { previousUsageId: 1 });
    scope.store.addSession({ id: 4, resourceId: 1, userId: owner.id, previousUsageId: 2, startTime: new Date() });
    // Newer than the continuation: ending the newest own session would take this one.
    scope.store.addSession({ id: 3, resourceId: 1, userId: owner.id, startTime: new Date(Date.now() + 60_000) });

    await expect(scope.service.endSession(1, owner, { usageId: 1 }, reader)).resolves.toMatchObject({ id: 4 });
    expect(scope.store.sessionById(3)?.endTime).toBeNull();
  });

  it('refuses with the retryable pending-switch error once its short wait is over', async () => {
    runningSession(scope, { id: 1, userId: owner.id });
    await scope.store.saveAttempt({
      id: 'switch',
      resourceId: 1,
      kind: 'project-switch',
      candidateUsageId: null,
      previousUsageId: 1,
      transitionTime: new Date(),
    } as never);

    await expect(scope.service.endSession(1, owner, { usageId: 1 }, reader)).rejects.toBeInstanceOf(
      ProjectSwitchPendingError,
    );
    expect(scope.store.sessionById(1)?.endTime).toBeNull();
  });

  describe('while another change of the machine holds the end off', () => {
    const holdMachine = () =>
      scope.store.saveAttempt({
        id: 'takeover',
        resourceId: 1,
        kind: 'takeover',
        candidateUsageId: null,
        previousUsageId: null,
        transitionTime: new Date(),
      } as never);
    const release = () => scope.store.deleteAttempt('takeover', 1);

    it('waits for it and then ends nothing when it ended the named session and a newer one runs', async () => {
      runningSession(scope, { id: 1, userId: owner.id });
      await holdMachine();
      setTimeout(() => {
        void scope.store.endSessionIfOpen(1, { endTime: new Date(), endNotes: null });
        runningSession(scope, { id: 2, userId: owner.id });
        void release();
      }, 50);

      await expect(
        scope.service.endSession(1, owner, { usageId: 1 }, { followOwnSessionWithinMs: 1_000 }),
      ).rejects.toBeInstanceOf(OwnSessionAlreadyEndedError);
      expect(scope.store.sessionById(2)?.endTime).toBeNull();
    });

    it('waits for it and ends the named session when that still runs', async () => {
      runningSession(scope, { id: 1, userId: owner.id });
      await holdMachine();
      setTimeout(() => void release(), 50);

      await expect(
        scope.service.endSession(1, owner, { usageId: 1 }, { followOwnSessionWithinMs: 1_000 }),
      ).resolves.toMatchObject({ id: 1 });
    });

    it('gives up with the busy refusal once its wait is over', async () => {
      runningSession(scope, { id: 1, userId: owner.id });
      await holdMachine();

      await expect(scope.service.endSession(1, owner, { usageId: 1 }, reader)).rejects.toBeInstanceOf(
        LifecycleInProgressError,
      );
      expect(scope.store.sessionById(1)?.endTime).toBeNull();
    });
  });

  it("ends somebody else's named session as before and never follows it", async () => {
    scope.introducers.canMaintain.mockResolvedValue(true);
    runningSession(scope, { id: 5, userId: 9 });

    await expect(scope.service.endSession(1, owner, { usageId: 5 }, reader)).resolves.toMatchObject({ id: 5 });

    // Session 7 continues 6 after a split: a force-stop naming 6 must not follow it.
    scope.store.addSession({ id: 6, resourceId: 1, userId: 9, endTime: new Date() });
    scope.store.addSession({ id: 7, resourceId: 1, userId: 9, previousUsageId: 6, startTime: new Date() });
    const refused = scope.service.endSession(1, owner, { usageId: 6 }, reader);
    await expect(refused).rejects.toBeInstanceOf(NamedSessionNotActiveError);
    await expect(refused).rejects.not.toBeInstanceOf(OwnSessionAlreadyEndedError);
    expect(scope.store.sessionById(7)?.endTime).toBeNull();
  });

  it('without a usageId still ends the newest own session', async () => {
    runningSession(scope, { id: 1, userId: owner.id });
    runningSession(scope, { id: 2, userId: owner.id });

    await expect(scope.service.endSession(1, owner, {}, reader)).resolves.toMatchObject({ id: 2 });
    expect(scope.store.sessionById(1)?.endTime).toBeNull();
  });

  it('without the option an ended own session stays the plain refusal', async () => {
    endedSession(1);

    const refused = scope.service.endSession(1, owner, { usageId: 1 });
    await expect(refused).rejects.toBeInstanceOf(NamedSessionNotActiveError);
    await expect(refused).rejects.not.toBeInstanceOf(OwnSessionAlreadyEndedError);
  });
});
