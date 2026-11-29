import { ProjectChangeMode } from '@attraccess/application-models';
import { Project, ResourceUsage, ResourceUsageLifecycleAttempt } from '@attraccess/database-entities';
import { ConflictException } from '@nestjs/common';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import type { ResourceUsageService } from '../sessions/resource-usage.service';
import { otherInstance, parkNextFlow, parkTransactionAt, settledOrBlocked } from './project-change-races.test-fixture';

jest.setTimeout(60_000);

/**
 * ATT-1421: moving a whole session to another project, while a stop, a takeover or another change of the same session
 * comes from another API instance. The record either runs on (or ends) under the new project, or the move never
 * happened; nothing is left pending.
 */
describe('Moving a whole running session to another project while other changes race it', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();

  const usages = () => scope.source.getRepository(ResourceUsage).find({ order: { id: 'ASC' } });
  const attempts = () => scope.source.getRepository(ResourceUsageLifecycleAttempt).count();
  const startInProject = () => scope.usage.startSession(1, scope.users[0], { projectId: 1 });
  const change = (service: ResourceUsageService, mode: ProjectChangeMode, projectId: number | null) =>
    service.switchSessionProject(1, scope.users[0], { mode, projectId });
  const moveTo = (service: ResourceUsageService, projectId: number | null) =>
    change(service, ProjectChangeMode.WHOLE_SESSION, projectId);
  const stop = (service: ResourceUsageService) => service.endSession(1, scope.users[0], {});
  const takeOver = (service: ResourceUsageService) => service.startSession(1, scope.users[1], { forceTakeOver: true });

  /** Nothing is pending or left over, and no change of a whole session ever adds a record to the owner's session. */
  const expectNothingPending = async () => {
    const all = await usages();
    expect(all.filter((usage) => usage.lifecyclePending)).toEqual([]);
    expect(all.filter((usage) => usage.previousUsageId !== null)).toEqual([]);
    expect(all.filter((usage) => !usage.endTime).length).toBeLessThanOrEqual(1);
    expect(await attempts()).toBe(0);
  };

  /** The owner's record: on the new project exactly when the move went through. */
  const ownRecord = async (startedId: number, moved: PromiseSettledResult<unknown>) => {
    const own = (await usages()).find((usage) => usage.id === startedId) as ResourceUsage;
    expect(own.projectId).toBe(moved.status === 'fulfilled' ? 2 : 1);
    return own;
  };

  beforeEach(async () => {
    await resetTestFixture(scope);
    await scope.source.getRepository(Project).save([
      { id: 1, name: 'Old project', owner: scope.users[0] },
      { id: 2, name: 'New project', owner: scope.users[0] },
      { id: 3, name: 'Third project', owner: scope.users[0] },
    ]);
  });

  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.restoreAllMocks();
  });

  it.each([
    ['a stop', stop],
    ['a takeover', takeOver],
    ['a split', (other: ResourceUsageService) => change(other, ProjectChangeMode.SPLIT, 3)],
    ['another move', (other: ResourceUsageService) => moveTo(other, 3)],
  ])('refuses %s from another instance while the move is pending, and the move still commits', async (_name, race) => {
    const started = await startInProject();
    const parked = parkNextFlow(scope);
    const moving = moveTo(scope.usage, 2);
    await parked.entered;

    await expect(race(otherInstance(scope))).rejects.toBeInstanceOf(ConflictException);
    parked.release();
    await moving;

    expect(await usages()).toEqual([expect.objectContaining({ id: started.id, projectId: 2, endTime: null })]);
    await expectNothingPending();
  });

  it.each([
    ['stop', stop],
    ['takeover', takeOver],
  ])('refuses a move from another instance while a %s of the session is pending', async (_name, pending) => {
    const started = await startInProject();
    const parked = parkNextFlow(scope);
    const running = pending(scope.usage);
    await parked.entered;

    await expect(moveTo(otherInstance(scope), 2)).rejects.toBeInstanceOf(ConflictException);
    parked.release();
    await running;

    // The session ended under the project it ran on.
    const own = (await usages()).find((usage) => usage.id === started.id);
    expect(own).toMatchObject({ projectId: 1, endTime: expect.any(Date) });
    await expectNothingPending();
  });

  describe('inside the commit of the move', () => {
    /** Starts a move and holds it after the project changed, before commit. */
    const moveHeldAtCommit = async () => {
      const started = await startInProject();
      const commit = parkTransactionAt(scope, 'usage_session.project_reassigned');
      const moving = Promise.allSettled([moveTo(scope.usage, 2)]);
      await commit.entered;
      return { started, moving, commit };
    };

    it.each([
      [
        'a stop naming the session',
        (other: ResourceUsageService, usageId: number) => other.endSession(1, scope.users[0], { usageId }),
      ],
      ['a stop of the own session', (other: ResourceUsageService) => stop(other)],
    ])('agrees with %s from another instance', async (_name, racingStop) => {
      const { started, moving, commit } = await moveHeldAtCommit();
      const stopping = Promise.allSettled([racingStop(otherInstance(scope), started.id)]);
      await settledOrBlocked(scope, stopping);
      commit.release();

      const [[moved], [stopped]] = await Promise.all([moving, stopping]);
      expect([moved, stopped].some((outcome) => outcome.status === 'fulfilled')).toBe(true);
      const own = await ownRecord(started.id, moved);
      // A stop that went through ended the record, on the project the move left it on; else it runs on.
      expect(own.endTime === null).toBe(stopped.status === 'rejected');
      await expectNothingPending();
    });

    it('agrees with a takeover from another instance', async () => {
      const { started, moving, commit } = await moveHeldAtCommit();
      const takingOver = Promise.allSettled([takeOver(otherInstance(scope))]);
      await settledOrBlocked(scope, takingOver);
      commit.release();

      const [[moved], [takeover]] = await Promise.all([moving, takingOver]);
      expect([moved, takeover].some((outcome) => outcome.status === 'fulfilled')).toBe(true);
      const own = await ownRecord(started.id, moved);
      expect(own.endTime === null).toBe(takeover.status === 'rejected');
      // A takeover that went through leaves only the new user's session; else the owner's record runs on.
      const open = (await usages()).filter((usage) => !usage.endTime);
      expect(open.map((usage) => usage.userId)).toEqual(takeover.status === 'fulfilled' ? [2] : [1]);
      await expectNothingPending();
    });
  });
});
