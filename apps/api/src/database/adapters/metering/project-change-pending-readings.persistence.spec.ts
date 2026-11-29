import { Project, ResourceMeteringOperation, ResourceMeteringSession } from '@attraccess/database-entities';
import { ProjectChangeMode, ResourceFlowNodeType } from '@attraccess/application-models';
import { closeMeteringFixture, resetTestFixture } from './fixtures/setup.test-fixture';
import { createFlowDefinedMeteringFixture } from './fixtures/flow-defined-meters.test-fixture';

jest.setTimeout(60_000);

/**
 * ATT-1421: meter readings of other flow runs while the project of a session is changing. Moving the whole session
 * never changes who a meter belongs to or where a usage begins; a split does.
 */
describe('Meter readings while a project change is pending', () => {
  const scope = createFlowDefinedMeteringFixture();

  beforeEach(async () => {
    await resetTestFixture(scope);
    await scope.source.getRepository(Project).save([
      { id: 1, name: 'Old', owner: scope.users[0] },
      { id: 2, name: 'New', owner: scope.users[0] },
    ]);
  });

  afterEach(async () => {
    scope.usage?.onModuleDestroy();
    await closeMeteringFixture(scope);
    jest.restoreAllMocks();
  });

  async function setUpMeter(rate = 30, collect: object = {}) {
    await scope.seedMeter({}, { finalAttempts: 1, finalRetryDelaySeconds: 0, ...collect });
    await scope.metering.setRate(1, 1, rate);
    scope.onStart = jest.fn(({ complete }) => complete({ kind: 'ready', baseline: { value: '100' } }));
  }

  const start = () => scope.usage.startSession(1, scope.users[0], { projectId: 1 } as never);
  const change = (mode: ProjectChangeMode) =>
    scope.usage.switchSessionProject(1, scope.users[0], { mode, projectId: 2 });
  /** A Report meter node of a flow run that is not the one of the change, for example started by a button. */
  const push = (units: string) => scope.metering.report(1, 1, { kind: 'reading', value: units, mode: 'increment' });

  /** Runs `during` from inside the flow of the change, while its attempt is pending. */
  function whilePending(trigger: ResourceFlowNodeType, during: (attemptId: string) => Promise<void>) {
    const real = scope.flows.runFlow.getMockImplementation() as (...args: unknown[]) => Promise<unknown[]>;
    scope.flows.runFlow.mockImplementation(async (...args: unknown[]) => {
      if (args[1] !== trigger) return real(...args);
      await during((args[4] as { lifecycleAttemptId: string }).lifecycleAttemptId);
      return [];
    });
  }
  const whileMoving = (during: (attemptId: string) => Promise<void>) =>
    whilePending(ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED, during);

  it('books a reading another flow pushes during a whole move on the running session', async () => {
    await setUpMeter();
    const session = await start();
    await push('5');
    const outcomes: unknown[] = [];
    whileMoving(async () => {
      outcomes.push(await push('5').then(() => 'accepted', String));
    });

    await change(ProjectChangeMode.WHOLE_SESSION);
    await push('5');

    expect(outcomes).toEqual(['accepted']);
    expect(await scope.source.getRepository(ResourceMeteringSession).find()).toEqual([
      expect.objectContaining({ usageId: session.id, latestValue: '15000000000' }),
    ]);
  });

  it('books a reading of the flow of the whole move itself on the running session', async () => {
    await setUpMeter();
    const session = await start();
    whileMoving((attemptId) =>
      scope.metering.report(1, 1, { kind: 'reading', value: '5', mode: 'increment' }, undefined, attemptId),
    );

    await change(ProjectChangeMode.WHOLE_SESSION);

    expect(await scope.sessionOf(session.id)).toMatchObject({ latestValue: '5000000000' });
  });

  it('keeps refusing a reading of another flow during a split, which changes whose the meter is', async () => {
    await setUpMeter();
    await start();
    scope.onCollect = ({ complete }) => complete({ kind: 'reading', value: '100' });
    const outcomes: unknown[] = [];
    whilePending(ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED, async () => {
      outcomes.push(await push('5').then(() => 'accepted', String));
    });

    await change(ProjectChangeMode.SPLIT);

    expect(outcomes).toEqual([expect.stringContaining('METER_LIFECYCLE_BUSY')]);
  });

  it.each([
    [ProjectChangeMode.WHOLE_SESSION, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED, 1],
    [ProjectChangeMode.SPLIT, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED, 0],
  ])('polls a meter without a session during a pending change (%s)', async (mode, trigger, polls) => {
    // A tracking-only meter whose start failed is skipped for the session: its polls are idle collections.
    await setUpMeter(0, { interimIntervalMinutes: 1 });
    scope.onStart = jest.fn(async () => {
      throw new Error('meter offline');
    });
    await start();
    expect(await scope.source.getRepository(ResourceMeteringSession).count()).toBe(0);
    scope.onCollect = ({ complete }) => complete({ kind: 'reading', value: '107' });
    const interim = () => scope.source.getRepository(ResourceMeteringOperation).findBy({ kind: 'interim' });
    let during: unknown[] = [];
    whilePending(trigger, async () => {
      await scope.metering.collectInterimReadings();
      during = await interim();
    });

    await change(mode);

    expect(during).toHaveLength(polls);
    expect(during).toEqual(Array(polls).fill(expect.objectContaining({ status: 'completed', sessionId: null })));
  });
});
