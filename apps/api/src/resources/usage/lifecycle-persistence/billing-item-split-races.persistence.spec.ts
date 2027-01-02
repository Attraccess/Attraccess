import { ProjectChangeMode, type FlowNodeRecord } from '@attraccess/application-models';
import {
  BillingTransaction,
  BillingTransactionItem,
  Project,
  Resource,
  ResourceUsage,
} from '@attraccess/database-entities';
import { TypeOrmFlowBillingItemStore } from '../../../database/adapters/flows/typeorm-flow-billing-item.store';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import type { TransactionScope } from '../../../database/unit-of-work';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { BillingSetAdditionalItemsExecutor } from '../../flows/node-executors/billing-set-additional-items.executor';
import type { NodeExecutionContext } from '../../flows/node-executors/node-executor.interface';
import { otherInstance, parkTransactionAt, settledOrBlocked } from './project-change-races.test-fixture';

jest.setTimeout(60_000);

/** ATT-1452: the real split and the real bill rows. An item is neither lost nor billed twice, and follows the session. */
describe('Adding a billing item from a flow around a project split', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();
  const data = { name: 'Energy', description: 'Meter', externalReference: 'meter-1', quantity: 3, unitPrice: 5 };

  const parts = () => scope.source.getRepository(ResourceUsage).find({ order: { id: 'ASC' } });
  const start = () => scope.usage.startSession(1, scope.users[0], { projectId: 1 });
  const splitTo = (projectId: number, usageId: number) =>
    scope.usage.switchSessionProject(1, scope.users[0], { mode: ProjectChangeMode.SPLIT, projectId, usageId });
  const addItem = async (payload: object) => {
    const unitOfWork = unitOfWorkFor(scope.source);
    const bills = new TypeOrmFlowBillingItemStore(scope.source, unitOfWork);
    await new BillingSetAdditionalItemsExecutor(otherInstance(scope), bills, unitOfWork).execute(
      { resourceId: 1, data } as unknown as FlowNodeRecord,
      payload,
      { compileTemplate: (template: string) => template } as NodeExecutionContext,
    );
  };
  /** The added items, each with the part it was billed to. */
  const billed = async () => {
    const bills = await scope.source.getRepository(BillingTransaction).find();
    const items = await scope.source.getRepository(BillingTransactionItem).find({ where: { name: data.name } });
    return items.map(({ billingTransactionId, quantity }) => ({
      usageId: bills.find(({ id }) => id === billingTransactionId)?.resourceUsageId,
      quantity,
    }));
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

  it.each([1, 3])('bills the running part after two splits (sessions at once: %s)', async (maxParallelSessions) => {
    await scope.source.getRepository(Resource).update(1, { maxParallelSessions });
    const first = await start();
    await splitTo(2, first.id);
    const second = (await parts())[1];
    await splitTo(1, second.id);

    await addItem({ usageId: first.id });

    const all = await parts();
    expect(all).toHaveLength(3);
    expect(await billed()).toEqual([{ usageId: all[2].id, quantity: 3 }]);
  });

  it.each([
    ['that names the session', (usageId: number) => ({ usageId })],
    ['without a session', () => ({})],
  ])('waits for a split that commits meanwhile, then bills its new part (flow %s)', async (_what, payloadFor) => {
    const first = await start();
    const parked = parkTransactionAt(scope, 'usage_session.project_switched');
    const splitting = splitTo(2, first.id);
    await parked.entered;

    let added = false;
    const adding = addItem(payloadFor(first.id)).then(() => (added = true));
    await settledOrBlocked(scope, adding);
    expect(added).toBe(false);
    parked.release();
    await Promise.all([splitting, adding]);

    expect(await billed()).toEqual([{ usageId: (await parts())[1].id, quantity: 3 }]);
  });

  it('bills the new part when the split removes the bill of a free part meanwhile', async () => {
    scope.billing.chargeForResourceUsage.mockImplementation(
      async (session: ResourceUsage, transaction: TransactionScope) => {
        await unitOfWorkFor(scope.source)
          .handleOf(transaction)
          .delete(BillingTransaction, { resourceUsageId: session.id });
      },
    );
    const first = await start();
    const parked = parkTransactionAt(scope, 'usage_session.project_switched');
    const splitting = splitTo(2, first.id);
    await parked.entered;

    const adding = addItem({ usageId: first.id });
    await settledOrBlocked(scope, adding);
    parked.release();
    await Promise.all([splitting, adding]);

    expect(await billed()).toEqual([{ usageId: (await parts())[1].id, quantity: 3 }]);
  });
});
