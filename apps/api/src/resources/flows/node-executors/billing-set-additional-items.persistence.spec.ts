import { Logger } from '@nestjs/common';
import { BillingTransaction, BillingTransactionItem, ResourceUsage } from '@attraccess/database-entities';
import { BillingTransactionStatus, FlowNodeRecord } from '@attraccess/application-models';
import { DataSource, EntitySchema } from 'typeorm';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import { TypeOrmFlowBillingItemStore } from '../../../database/adapters/flows/typeorm-flow-billing-item.store';
import { ResourceUsageService } from '../../usage/sessions/resource-usage.service';
import { NoUsageSessionError } from '../errors/no-usage-session.error';
import { BillingSetAdditionalItemsExecutor } from './billing-set-additional-items.executor';
import { NodeExecutionContext } from './node-executor.interface';
import { legacyEngineTransactionScope } from '../../../database/adapters/common/legacy-engine-transaction';
import { createTestDataSource, closeTestDataSource } from '../../../test-utils/test-database';

const schemas = [
  new EntitySchema<ResourceUsage>({
    name: 'ResourceUsage',
    target: ResourceUsage,
    tableName: 'resource_usage',
    columns: {
      id: { type: Number, primary: true },
      resourceId: { type: Number },
      endTime: { type: Date, nullable: true },
    },
  }),
  new EntitySchema<BillingTransaction>({
    name: 'BillingTransaction',
    target: BillingTransaction,
    tableName: 'billing_transaction',
    columns: {
      id: { type: Number, primary: true },
      resourceUsageId: { type: Number },
      amount: { type: Number },
      status: { type: String },
    },
    relations: {
      resourceUsage: { type: 'one-to-one', target: 'ResourceUsage', joinColumn: { name: 'resourceUsageId' } },
    },
  }),
  new EntitySchema<BillingTransactionItem>({
    name: 'BillingTransactionItem',
    target: BillingTransactionItem,
    tableName: 'billing_transaction_item',
    columns: {
      id: { type: Number, primary: true, generated: true },
      billingTransactionId: { type: Number },
      name: { type: String },
      description: { type: String, nullable: true },
      externalReference: { type: String, nullable: true },
      quantity: { type: Number },
      unitPrice: { type: Number },
    },
  }),
];

describe('Additional billing items around finalization', () => {
  let source: DataSource;
  let executor: BillingSetAdditionalItemsExecutor;
  let store: TypeOrmFlowBillingItemStore;
  const item = { name: 'Energy', description: 'Meter', externalReference: 'meter-1', quantity: 3, unitPrice: 5 };
  const node = { resourceId: 1, data: item } as unknown as FlowNodeRecord;
  const ctx = { compileTemplate: (template: string) => template } as NodeExecutionContext;

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    source = await createTestDataSource({ synchronize: true, entities: schemas });
    await source.getRepository(ResourceUsage).save({ id: 1, resourceId: 1 });
    await source
      .getRepository(BillingTransaction)
      .save({ id: 1, resourceUsageId: 1, status: BillingTransactionStatus.Pending, amount: 0 });
    const unitOfWork = unitOfWorkFor(source);
    store = new TypeOrmFlowBillingItemStore(source, unitOfWork);
    executor = new BillingSetAdditionalItemsExecutor(
      {
        getActiveSessionsForResource: jest.fn().mockResolvedValue([{ id: 1 }]),
        findLatestPartId: jest.fn(async (usageId: number) => usageId),
        isBillingAvailable: jest.fn().mockResolvedValue(true),
      } as unknown as ResourceUsageService,
      store,
      unitOfWork,
    );
  });

  afterEach(async () => {
    await closeTestDataSource(source);
    jest.restoreAllMocks();
  });

  it.each([
    { status: BillingTransactionStatus.Completed, existing: false },
    { status: BillingTransactionStatus.Completed, existing: true },
    { status: BillingTransactionStatus.Failed, existing: false },
    { status: BillingTransactionStatus.Failed, existing: true },
  ])('rejects delayed flow billing for $status transactions (existing=$existing)', async ({ status, existing }) => {
    await source.getRepository(BillingTransaction).update(1, { status, amount: -15 });
    if (existing) await source.getRepository(BillingTransactionItem).save({ ...item, billingTransactionId: 1 });
    const before = await source.getRepository(BillingTransactionItem).find();

    await expect(executor.execute(node, { id: 1, quantity: 2 }, ctx)).rejects.toBeInstanceOf(NoUsageSessionError);

    expect(await source.getRepository(BillingTransactionItem).find()).toEqual(before);
    expect(await source.getRepository(BillingTransaction).findOneBy({ id: 1 })).toMatchObject({ status, amount: -15 });
  });

  it('takes an item for a usage without a bill, which started without billing, and stores nothing', async () => {
    await source.getRepository(ResourceUsage).save({ id: 2, resourceId: 1 });

    await expect(
      source.transaction((manager) =>
        store.addToPendingBill({ usageId: 2, resourceId: 1 }, item, legacyEngineTransactionScope(manager)),
      ),
    ).resolves.toBe(true);

    expect(await source.getRepository(BillingTransactionItem).count()).toBe(0);
    expect(await source.getRepository(BillingTransaction).count()).toBe(1);
  });

  it('refuses an item for an ended usage without a bill: a free part loses its bill when it is settled', async () => {
    await source.getRepository(ResourceUsage).save({ id: 2, resourceId: 1, endTime: new Date() });

    await expect(
      source.transaction((manager) =>
        store.addToPendingBill({ usageId: 2, resourceId: 1 }, item, legacyEngineTransactionScope(manager)),
      ),
    ).resolves.toBe(false);
  });

  it('refuses an item for a usage whose bill is completed', async () => {
    await source.getRepository(BillingTransaction).update(1, { status: BillingTransactionStatus.Completed });

    await expect(
      source.transaction((manager) =>
        store.addToPendingBill({ usageId: 1, resourceId: 1 }, item, legacyEngineTransactionScope(manager)),
      ),
    ).resolves.toBe(false);

    expect(await source.getRepository(BillingTransactionItem).count()).toBe(0);
  });

  it('appends and deduplicates legitimate pending event-flow items', async () => {
    await executor.execute(node, { quantity: 2 }, ctx);
    await executor.execute(node, { id: 1, quantity: 4 }, ctx);

    expect(await source.getRepository(BillingTransactionItem).find()).toEqual([
      expect.objectContaining({ billingTransactionId: 1, name: 'Energy', quantity: 6, unitPrice: 5 }),
    ]);
  });

  it('keeps item writes inside the caller-owned transaction and rejects completed bills there too', async () => {
    await expect(
      source.transaction(async (manager) => {
        const transactionManager = legacyEngineTransactionScope(manager);
        await executor.execute(node, { id: 1, quantity: 2 }, { ...ctx, transactionManager });
        throw new Error('caller rolled back');
      }),
    ).rejects.toThrow('caller rolled back');
    expect(await source.getRepository(BillingTransactionItem).count()).toBe(0);
    await source.getRepository(BillingTransaction).update(1, { status: BillingTransactionStatus.Completed });

    await expect(
      source.transaction((manager) =>
        executor.execute(
          node,
          { id: 1, quantity: 2 },
          { ...ctx, transactionManager: legacyEngineTransactionScope(manager) },
        ),
      ),
    ).rejects.toBeInstanceOf(NoUsageSessionError);
    expect(await source.getRepository(BillingTransactionItem).count()).toBe(0);
  });

  it('rejects a delayed item that waits for finalization without changing its frozen bill', async () => {
    let entered!: () => void;
    let release!: () => void;
    const phaseEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const finishPhase = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Finalization changes the bill and keeps its transaction (and the row lock) open for a while.
    const finalization = source.transaction(async (manager) => {
      await manager.update(BillingTransaction, 1, { status: BillingTransactionStatus.Completed, amount: -15 });
      entered();
      await finishPhase;
    });
    await phaseEntered;
    let settled = false;
    const delayedItem = executor.execute(node, { id: 1, quantity: 2 }, ctx).then(
      () => null,
      (error: unknown) => error,
    );
    void delayedItem.then(() => {
      settled = true;
    });
    // The delayed event must wait for the open finalization instead of passing the Pending check before its commit.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(settled).toBe(false);
    release();
    await finalization;
    const result = await delayedItem;

    expect(result).toBeInstanceOf(NoUsageSessionError);

    expect(await source.getRepository(BillingTransactionItem).count()).toBe(0);
    expect(await source.getRepository(BillingTransaction).findOneBy({ id: 1 })).toMatchObject({
      status: BillingTransactionStatus.Completed,
      amount: -15,
    });
  });
});
