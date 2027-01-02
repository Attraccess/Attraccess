import {
  BillingTransactionStatus,
  ProjectChangeMode,
  ProjectSwitchCharging,
  ResourceFlowNodeType,
  type FlowNodeRecord,
} from '@attraccess/application-models';
import {
  BillingTransaction,
  BillingTransactionItem,
  Project,
  ResourceUsage,
  ResourceUsageLifecycleAttempt,
  User,
} from '@attraccess/database-entities';
import { InsufficientBalanceError } from '../../../billing/errors/insufficient-balance.error';
import {
  type BillingConnection,
  createBillingConnection,
} from '../../../database/adapters/billing/billing-persistence.test-fixture';
import { TypeOrmFlowBillingItemStore } from '../../../database/adapters/flows/typeorm-flow-billing-item.store';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { LicenseModuleType } from '../../../license/license.service';
import { BillingSetAdditionalItemsExecutor } from '../../flows/node-executors/billing-set-additional-items.executor';
import type { NodeExecutionContext } from '../../flows/node-executors/node-executor.interface';

jest.setTimeout(60_000);

const { Pending, Completed } = BillingTransactionStatus;
const PRICES = { creditsPerUsage: 5, sessionDurationCreditsPerMinute: 2, operatingDurationCreditsPerMinute: 3 };
const NO_PRICES = { creditsPerUsage: 0, sessionDurationCreditsPerMinute: 0, operatingDurationCreditsPerMinute: 0 };
/** What a part of ten minutes costs: with the price per use, and as a continuation that does not pay it again. */
const WHOLE = 25;
const CONTINUED = 20;

/**
 * A session, or a part of it after a project switch, is charged only if billing was available both when it started and
 * when it ended. The real billing service decides here what a part costs.
 */
describe('Sessions while the billing module is missing', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();
  let billing: BillingConnection['service'];

  const setBilling = (available: boolean) =>
    available
      ? scope.license.missing.delete(LicenseModuleType.BILLING)
      : scope.license.missing.add(LicenseModuleType.BILLING);
  const pass = (minutes: number) => jest.setSystemTime(Date.now() + minutes * 60_000);
  const pay = (amount: number) =>
    scope.source.getRepository(BillingTransaction).save({ userId: 1, amount, status: Completed });
  const balanceOf = async (userId: number) =>
    (await scope.source.getRepository(User).findOneByOrFail({ id: userId })).creditBalance;

  const start = (user = 0) => scope.usage.startSession(1, scope.users[user], { projectId: 1 });
  const takeOver = () => scope.usage.startSession(1, scope.users[1], { forceTakeOver: true });
  const switchTo = (projectId: number) =>
    scope.usage.switchSessionProject(1, scope.users[0], { mode: ProjectChangeMode.SPLIT, projectId });
  const end = (user = 0) => scope.usage.endSession(1, scope.users[user], {});

  const parts = () => scope.source.getRepository(ResourceUsage).find({ order: { id: 'ASC' } });
  const billOf = (resourceUsageId: number) =>
    scope.source.getRepository(BillingTransaction).findOneBy({ resourceUsageId });
  /** What each usage was charged; null for one without a bill. */
  const charges = async () =>
    Promise.all(
      (await parts()).map(async ({ id }) => {
        const bill = await billOf(id);
        if (bill) expect(bill.status).toBe(Completed);
        return bill && -bill.amount;
      }),
    );

  beforeEach(async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-01T10:00:00.000Z'),
      // Only the clock: the database driver needs its timers.
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
        'performance',
        'hrtime',
      ],
    });
    await resetTestFixture(scope);
    await scope.source.getRepository(Project).save([
      { id: 1, name: 'Old project', owner: scope.users[0] },
      { id: 2, name: 'New project', owner: scope.users[0] },
    ]);
    billing = createBillingConnection(scope.source).service;
    for (const method of Object.keys(scope.billing) as (keyof typeof scope.billing)[]) {
      scope.billing[method].mockImplementation((billing[method] as (...args: unknown[]) => unknown).bind(billing));
    }
    await billing.getResourceBillingConfiguration(1); // creates it
    await billing.updateResourceBillingConfiguration(1, {
      creditsPerUsage: PRICES.creditsPerUsage,
      creditsPerMinute: PRICES.sessionDurationCreditsPerMinute,
      creditsPerOperatingMinute: PRICES.operatingDurationCreditsPerMinute,
    });
  });

  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('from start to end', () => {
    it('starts and ends without a balance check, bill or notification', async () => {
      setBilling(false);
      await start();
      expect(await parts()).toEqual([expect.objectContaining(NO_PRICES)]);
      pass(10);
      await end();

      expect((await parts())[0].endTime).not.toBeNull();
      expect(await charges()).toEqual([null]);
      expect(scope.billing.validateResourceUsageStart).not.toHaveBeenCalled();
      expect(scope.billing.chargeForResourceUsage).not.toHaveBeenCalled();
      expect(scope.billing.notifyResourceUsageCharge).not.toHaveBeenCalled();
    });

    it.each([
      ['started without billing and ended with it', false, true],
      ['started with billing and ended without it', true, false],
    ])('does not charge a session %s', async (_when, atStart, atEnd) => {
      await pay(100);
      setBilling(atStart);
      const { id } = await start();
      expect((await billOf(id))?.status).toBe(atStart ? Pending : undefined);
      pass(10);
      setBilling(atEnd);
      await end();

      expect(await charges()).toEqual([null]);
      expect(await balanceOf(1)).toBe(100);
      expect(scope.billing.chargeForResourceUsage).not.toHaveBeenCalled();
      expect(scope.billing.notifyResourceUsageCharge).not.toHaveBeenCalled();
    });

    it('still charges with billing at start and end', async () => {
      await pay(100);
      await start();
      pass(10);
      await end();

      expect(await charges()).toEqual([WHOLE]);
      expect(await balanceOf(1)).toBe(100 - WHOLE);
    });
  });

  describe('over a project switch', () => {
    it.each<[string, { states: boolean[]; priced: boolean[]; charged: (number | null)[] }]>([
      ['on throughout', { states: [true, true, true], priced: [true, true], charged: [WHOLE, CONTINUED] }],
      ['off throughout', { states: [false, false, false], priced: [false, false], charged: [null, null] }],
      ['on, off at the switch', { states: [true, false, false], priced: [true, false], charged: [null, null] }],
      ['off, on at the switch', { states: [false, true, true], priced: [false, true], charged: [null, CONTINUED] }],
      ['off only at the switch', { states: [true, false, true], priced: [true, false], charged: [null, null] }],
      ['on only at the switch', { states: [false, true, false], priced: [false, true], charged: [null, null] }],
      ['off at the end', { states: [true, true, false], priced: [true, true], charged: [WHOLE, null] }],
      [
        'on, off at the first switch, on at the second',
        { states: [true, false, true, true], priced: [true, false, true], charged: [null, null, CONTINUED] },
      ],
    ])('prices, bills and charges each part: billing %s', async (_name, { states, priced, charged }) => {
      await pay(100);
      setBilling(states[0]);
      await start();
      for (const [index, available] of states.slice(1, -1).entries()) {
        pass(10);
        setBilling(available);
        const { id } = await switchTo(index % 2 ? 1 : 2);
        // Only a part that starts with billing has a bill.
        expect((await billOf(id))?.status).toBe(available ? Pending : undefined);
      }
      pass(10);
      setBilling(states[states.length - 1]);
      await end();

      expect(await parts()).toEqual(priced.map((has) => expect.objectContaining(has ? PRICES : NO_PRICES)));
      expect(await charges()).toEqual(charged);
      expect(await balanceOf(1)).toBe(100 - charged.reduce<number>((sum, charge) => sum + (charge ?? 0), 0));
    });

    it('takes the current prices for a part after one without billing, charged like a new session', async () => {
      await pay(100);
      setBilling(false);
      await start();
      await billing.updateResourceBillingConfiguration(1, {
        creditsPerUsage: 7,
        creditsPerMinute: 1,
        projectSwitchCharging: ProjectSwitchCharging.NEW_SESSION,
      });
      pass(10);
      setBilling(true);
      await switchTo(2);
      pass(10);
      await end();

      expect(await charges()).toEqual([null, 7 + 10]);
    });

    it('refuses no balance while billing is missing, and does again with billing', async () => {
      await billing.updateResourceBillingConfiguration(1, { projectSwitchCharging: ProjectSwitchCharging.NEW_SESSION });
      expect(await balanceOf(1)).toBe(0);
      setBilling(false);

      await start();
      const second = await switchTo(2);

      expect(second.projectId).toBe(2);
      setBilling(true);
      await expect(switchTo(1)).rejects.toBeInstanceOf(InsufficientBalanceError);
      expect(await parts()).toHaveLength(2);
      expect((await parts())[1]).toMatchObject({ id: second.id, endTime: null });
    });
  });

  describe('taken over', () => {
    it('charges nobody while billing is missing, not even a session that started with it', async () => {
      await pay(100);
      const { id: billed } = await start();
      expect((await billOf(billed))?.status).toBe(Pending);
      pass(10);
      setBilling(false);

      await takeOver();

      expect(await parts()).toEqual([
        expect.objectContaining({ ...PRICES, endTime: new Date() }),
        expect.objectContaining({ ...NO_PRICES, userId: 2, endTime: null }),
      ]);
      pass(10);
      await end(1);
      expect(await charges()).toEqual([null, null]);
      expect(await balanceOf(1)).toBe(100);
      expect(await balanceOf(2)).toBe(0);
      expect(scope.billing.notifyResourceUsageCharge).not.toHaveBeenCalled();
    });

    it('charges only the new session when billing is back, and checks its balance', async () => {
      setBilling(false);
      await start();
      pass(10);
      setBilling(true);

      await expect(takeOver()).rejects.toBeInstanceOf(InsufficientBalanceError);
      expect(await parts()).toEqual([expect.objectContaining({ userId: 1, endTime: null })]);

      await scope.source.getRepository(BillingTransaction).save({ userId: 2, amount: 100, status: Completed });
      await takeOver();
      pass(10);
      await end(1);
      expect(await charges()).toEqual([null, WHOLE]);
    });
  });

  it('keeps the session running with its bill when the license check itself fails at the end', async () => {
    await pay(100);
    const { id } = await start();
    const bill = await billOf(id);
    await scope.source
      .getRepository(BillingTransactionItem)
      .save({ ...scope.draftItem, billingTransactionId: bill?.id });
    pass(10);
    scope.license.failure = new Error('the database is away');

    await expect(end()).rejects.toBe(scope.license.failure);

    expect(await parts()).toEqual([expect.objectContaining({ id, endTime: null })]);
    expect(await scope.source.getRepository(ResourceUsageLifecycleAttempt).count()).toBe(0);
    expect(await billOf(id)).toEqual(bill);
    expect(await scope.source.getRepository(BillingTransactionItem).count()).toBe(1);

    scope.license.failure = undefined;
    await end();
    expect(await charges()).toEqual([WHOLE + scope.draftItem.unitPrice * scope.draftItem.quantity]);
  });

  describe('with a flow that adds a billing item', () => {
    const addItem = (payload: object, lifecycleAttemptId?: string) => {
      const unitOfWork = unitOfWorkFor(scope.source);
      const store = new TypeOrmFlowBillingItemStore(scope.source, unitOfWork);
      return new BillingSetAdditionalItemsExecutor(scope.usage, store, unitOfWork).execute(
        { resourceId: 1, data: scope.draftItem } as unknown as FlowNodeRecord,
        payload,
        { compileTemplate: (template: string) => template, lifecycleAttemptId } as unknown as NodeExecutionContext,
      );
    };
    const items = () => scope.source.getRepository(BillingTransactionItem).countBy({ name: scope.draftItem.name });
    /** The stop flow adds the item, and `during` happens while it runs. Returns what it staged. */
    const addAtStop = (during: () => void = () => undefined) => {
      const staged: unknown[] = [];
      scope.flow.runFlow.mockImplementation(async (_resourceId, trigger, payload, _manager, { lifecycleAttemptId }) => {
        if (trigger !== ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED) return;
        await addItem({ id: payload.id }, lifecycleAttemptId);
        const { billingItems } = await scope.source
          .getRepository(ResourceUsageLifecycleAttempt)
          .findOneByOrFail({ id: lifecycleAttemptId });
        staged.push(...billingItems);
        during();
      });
      return staged;
    };

    it('leaves the pending bill of a session that started with billing alone', async () => {
      await pay(100);
      const { id } = await start();
      setBilling(false);

      await addItem({ usageId: id });
      await addItem({});

      expect((await billOf(id))?.status).toBe(Pending);
      expect(await items()).toBe(0);
    });

    it('does not fail without a running session', async () => {
      setBilling(false);

      await expect(addItem({})).resolves.toEqual({ payload: scope.draftItem });
    });

    it('stages nothing in the stop flow, also when billing is back before the session ended', async () => {
      await pay(100);
      await start();
      pass(10);
      const staged = addAtStop(() => setBilling(true));
      setBilling(false);

      await end();

      expect(staged).toEqual([]);
      expect(await charges()).toEqual([WHOLE]);
    });

    it('drops what the stop flow staged for a session that started without billing', async () => {
      setBilling(false);
      await start();
      pass(10);
      const staged = addAtStop();
      setBilling(true);

      await end();

      expect(staged).toHaveLength(1);
      expect(await charges()).toEqual([null]);
      expect(await items()).toBe(0);
    });

    it('bills the item of a stop flow while billing is there', async () => {
      await pay(100);
      await start();
      pass(10);
      addAtStop();

      await end();

      expect(await charges()).toEqual([WHOLE + scope.draftItem.unitPrice * scope.draftItem.quantity]);
    });
  });
});
