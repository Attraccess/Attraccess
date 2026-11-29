import {
  Project,
  ResourceMeteringOperation,
  ResourceMeteringSegment,
  ResourceMeteringSession,
} from '@attraccess/database-entities';
import { ProjectChangeMode, ResourceFlowNodeType, ResourceMeteringSessionStatus } from '@attraccess/application-models';
import { closeMeteringFixture, resetTestFixture } from './fixtures/setup.test-fixture';
import { createFlowDefinedMeteringFixture } from './fixtures/flow-defined-meters.test-fixture';

jest.setTimeout(60_000);

/**
 * ATT-1421: moving a whole session to another project is no meter boundary. The meter is neither read, started nor
 * settled; the record ends with everything it consumed, counted once, under the new project.
 */
describe('Metering a session moved as a whole to another project', () => {
  const scope = createFlowDefinedMeteringFixture();
  // A simulated cumulative meter: starts report it as baseline, collections as total.
  let counter: number;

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

  const readCounter = () => {
    scope.onCollect = ({ complete }) => complete({ kind: 'reading', value: String(counter) });
  };
  const meterOffline = () => {
    scope.onCollect = async () => {
      throw new Error('meter offline');
    };
  };

  async function setUpMeter() {
    await scope.seedMeter({}, { finalAttempts: 1, finalRetryDelaySeconds: 0 });
    await scope.metering.setRate(1, 1, 30);
    counter = 100;
    scope.onStart = jest.fn(({ complete }) => complete({ kind: 'ready', baseline: { value: String(counter) } }));
    readCounter();
  }

  const start = () => scope.usage.startSession(1, scope.users[0], { projectId: 1 } as never);
  const move = () =>
    scope.usage.switchSessionProject(1, scope.users[0], { mode: ProjectChangeMode.WHOLE_SESSION, projectId: 2 });
  const end = () => scope.usage.endSession(1, scope.users[0], {} as never);
  const charged = async (usageId: number) => Math.abs((await scope.items(usageId)).transaction.amount);
  /** A Report meter node adding `units` to the cumulative meter, in the flow run of `attemptId` or another one. */
  const push = (units: number, attemptId?: string) => {
    counter += units;
    return scope.metering.report(
      1,
      1,
      { kind: 'reading', value: String(units), mode: 'increment' },
      undefined,
      attemptId,
    );
  };
  const meteringRows = async () => ({
    sessions: await scope.source.getRepository(ResourceMeteringSession).find({ order: { id: 'ASC' } }),
    segments: await scope.source.getRepository(ResourceMeteringSegment).find({ order: { id: 'ASC' } }),
    operations: await scope.source.getRepository(ResourceMeteringOperation).find({ order: { id: 'ASC' } }),
  });
  const settledMeterSessions = async () =>
    (await scope.source.getRepository(ResourceMeteringSession).find()).map(({ usageId, status, consumedValue }) => [
      usageId,
      status,
      consumedValue,
    ]);

  /** Parks the flow of the move; `attemptId` names its flow run once `entered` resolves. */
  function parkMoveFlow() {
    const real = scope.flows.runFlow.getMockImplementation() as (...args: unknown[]) => Promise<unknown[]>;
    const parked = { attemptId: '', entered: undefined as unknown as Promise<void>, release: () => undefined };
    let enter!: () => void;
    parked.entered = new Promise<void>((resolve) => (enter = resolve));
    const released = new Promise<void>((resolve) => (parked.release = resolve));
    scope.flows.runFlow.mockImplementation(async (...args: unknown[]) => {
      if (args[1] !== ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED) return real(...args);
      parked.attemptId = (args[4] as { lifecycleAttemptId: string }).lifecycleAttemptId;
      enter();
      await released;
      return [];
    });
    return parked;
  }

  it('moves the session without touching its meter, even one that cannot be read, and bills it once at the end', async () => {
    await setUpMeter();
    const session = await start();
    meterOffline();
    const before = await meteringRows();
    scope.log = [];

    await expect(move()).resolves.toMatchObject({ id: session.id, projectId: 2 });

    expect(await meteringRows()).toEqual(before);
    expect(scope.log).toEqual([`flow:${ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED}`]);
    counter = 107;
    readCounter();
    await end();
    expect(await charged(session.id)).toBe(7 * 30);
    expect(await settledMeterSessions()).toEqual([[session.id, ResourceMeteringSessionStatus.Settled, '7000000000']]);
    expect(scope.onStart).toHaveBeenCalledTimes(1);
  });

  it('counts each reading pushed while the move is pending once', async () => {
    await setUpMeter();
    const session = await start();
    await push(2);
    const parked = parkMoveFlow();
    const moving = move();
    await parked.entered;

    // A Report meter node of another flow run, then one of the flow of the move itself.
    await push(3);
    await push(1, parked.attemptId);
    parked.release();
    await moving;
    await push(1);
    await end();

    // 2 + 3 + 1 + 1: the final reading of the cumulative counter (107) adds nothing more.
    expect(counter).toBe(107);
    expect(await charged(session.id)).toBe(7 * 30);
    expect(await settledMeterSessions()).toEqual([[session.id, ResourceMeteringSessionStatus.Settled, '7000000000']]);
    expect(scope.onStart).toHaveBeenCalledTimes(1);
  });
});
