import { ProjectChangeMode, ResourceFlowNodeType } from '@attraccess/application-models';
import {
  BillingTransaction,
  BillingTransactionItem,
  Project,
  Resource,
  ResourceOperatingInterval,
  ResourceUsage,
  ResourceUsageLifecycleAttempt,
} from '@attraccess/database-entities';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { FlowExecutionError } from '../../flows/errors/flow-execution.error';
import { watchSwitchHoldUps } from '../sessions/fixtures/switch-signals.test-fixture';
import { gate } from './project-change-races.test-fixture';

jest.setTimeout(60_000);

/**
 * ATT-1421: moving a whole session keeps everything that belongs to its record (the pending bill with its items, the
 * operating time, the deadline) on that record, which is charged once at its end, under the new project.
 */
describe('What a whole running session keeps when it moves to another project', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();

  const usages = () => scope.source.getRepository(ResourceUsage).find({ order: { id: 'ASC' } });
  const bills = () => scope.source.getRepository(BillingTransaction).find({ order: { id: 'ASC' } });
  const items = () => scope.source.getRepository(BillingTransactionItem).find({ order: { id: 'ASC' } });
  const intervals = () => scope.source.getRepository(ResourceOperatingInterval).find({ order: { id: 'ASC' } });
  const attempts = () => scope.source.getRepository(ResourceUsageLifecycleAttempt).count();
  const startInProject = () => scope.usage.startSession(1, scope.users[0], { projectId: 1 });
  const moveTo = (projectId: number | null) =>
    scope.usage.switchSessionProject(1, scope.users[0], { mode: ProjectChangeMode.WHOLE_SESSION, projectId });
  const end = () => scope.usage.endSession(1, scope.users[0], {});
  /** Distinct instants, nothing to wait for. */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  /** The flow of the move: adds a billing item like a Set additional items node, then does what `then` says. */
  const moveFlowStagesItem = (then: () => Promise<void> = async () => undefined) =>
    scope.flow.runFlow.mockImplementationOnce(async (resourceId, type, payload, _manager, options) => {
      expect(type).toBe(ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED);
      await scope.usage.stageLifecycleBillingItem(options.lifecycleAttemptId, resourceId, payload.id, {
        ...scope.draftItem,
        name: 'Reassign fee',
      });
      await then();
    });

  /** A running session with an item already on its pending bill. */
  const startWithItem = async () => {
    const started = await startInProject();
    const [bill] = await bills();
    await scope.source
      .getRepository(BillingTransactionItem)
      .save({ ...scope.draftItem, billingTransactionId: bill.id, name: 'Earlier item' });
    return { started, bill };
  };

  beforeEach(async () => {
    await resetTestFixture(scope);
    await scope.source.getRepository(Project).save([
      { id: 1, name: 'Old project', owner: scope.users[0] },
      { id: 2, name: 'New project', owner: scope.users[0] },
    ]);
  });

  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.restoreAllMocks();
  });

  describe('its bill', () => {
    it('adds an item its flow stages to the pending bill of the record, next to the earlier ones', async () => {
      const { started, bill } = await startWithItem();
      const earlier = await items();
      moveFlowStagesItem();

      await moveTo(2);

      expect(await bills()).toEqual([bill]);
      expect(await items()).toEqual([
        ...earlier,
        expect.objectContaining({ billingTransactionId: bill.id, name: 'Reassign fee', quantity: 3, unitPrice: 2 }),
      ]);
      expect(bill.resourceUsageId).toBe(started.id);
    });

    it('discards the item its flow staged when the flow fails, leaving the bill as it was', async () => {
      const { bill } = await startWithItem();
      const earlier = await items();
      moveFlowStagesItem(async () => {
        throw new FlowExecutionError('relay offline');
      });

      await expect(moveTo(2)).rejects.toBeInstanceOf(FlowExecutionError);

      expect(await bills()).toEqual([bill]);
      expect(await items()).toEqual(earlier);
      expect(await attempts()).toBe(0);
    });

    it('charges the moved record once at its end, on the bill it had before the move', async () => {
      const { started, bill } = await startWithItem();
      moveFlowStagesItem();
      await moveTo(2);
      scope.billing.chargeForResourceUsage.mockClear();

      await end();

      expect(scope.billing.chargeForResourceUsage).toHaveBeenCalledTimes(1);
      expect(scope.billing.chargeForResourceUsage.mock.calls[0][0]).toMatchObject({ id: started.id, projectId: 2 });
      expect(await scope.billing.chargeForResourceUsage.mock.results[0].value).toMatchObject({ id: bill.id });
      expect(await bills()).toEqual([expect.objectContaining({ id: bill.id, resourceUsageId: started.id })]);
      expect((await bills())[0].status).toBe('completed');
      expect((await items()).map((item) => item.billingTransactionId)).toEqual([bill.id, bill.id]);
    });
  });

  it('leaves the operating intervals as they are and books all operating time to the moved record', async () => {
    const started = await startInProject();
    await scope.operating.transition(1, 'operating');
    await tick();
    const before = await intervals();

    await moveTo(2);

    expect(await intervals()).toEqual(before);
    await tick();
    await scope.operating.transition(1, 'idle');
    await end();
    const [interval] = await intervals();
    const [record] = await usages();
    expect(record).toMatchObject({ id: started.id, projectId: 2 });
    const operatingMs = (interval.endTime as Date).getTime() - interval.startTime.getTime();
    expect(record.attributedOperatingDurationInMinutes).toBeCloseTo(operatingMs / 60_000, 6);
  });

  it.each([1, 2])(
    'applies an extension asked for while the move is pending to the same record, then on the new project (limit %i)',
    async (limit) => {
      await scope.source
        .getRepository(Resource)
        .update(1, {
          maxParallelSessions: limit,
          maxSessionDurationMinutes: 480,
          requireSessionDurationEstimate: true,
        });
      const started = await scope.usage.startSession(1, scope.users[0], { projectId: 1, estimatedDurationMinutes: 60 });
      const parked = gate();
      scope.flow.runFlow.mockImplementationOnce(parked.pass);
      const moving = moveTo(2);
      await parked.entered;
      const holdUps = watchSwitchHoldUps(scope.usage);

      const extension = { done: false };
      const extending = scope.usage
        .extendSession(1, scope.users[0], { extendByMinutes: 60 })
        .finally(() => (extension.done = true));
      // Alone on the machine it goes through at once; on a shared one it waits for the turn the move holds.
      if (limit === 1) await extending;
      else await holdUps.heldUp();
      expect(extension.done).toBe(limit === 1);
      parked.release();
      await moving;

      await expect(extending).resolves.toMatchObject({ id: started.id });
      expect(await usages()).toEqual([
        expect.objectContaining({
          id: started.id,
          projectId: 2,
          endTime: null,
          autoEndAt: new Date((started.autoEndAt as Date).getTime() + 60 * 60_000),
        }),
      ]);
      expect(await attempts()).toBe(0);
    },
  );
});
