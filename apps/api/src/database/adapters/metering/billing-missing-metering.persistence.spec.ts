import { MeterAllocationKind, ProjectChangeMode, ResourceMeteringSessionStatus } from '@attraccess/application-models';
import {
  BillingTransaction,
  Project,
  Resource,
  ResourceMeter,
  ResourceMeteringSegment,
  ResourceMeteringSession,
} from '@attraccess/database-entities';
import { LicenseModuleType } from '../../../license/license.service';
import { createFlowDefinedMeteringFixture } from './fixtures/flow-defined-meters.test-fixture';
import { closeMeteringFixture, resetTestFixture } from './fixtures/setup.test-fixture';

jest.setTimeout(60_000);

const { Active, Pending, Settled } = ResourceMeteringSessionStatus;
const RATE = 30;
const units = (value: number) => String(Math.round(value * 1_000_000_000));

/** Without billing the meters go on measuring, and what they measure is never charged. */
describe('Metering while the billing module is missing', () => {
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

  const setBilling = (available: boolean) =>
    available
      ? scope.license.missing.delete(LicenseModuleType.BILLING)
      : scope.license.missing.add(LicenseModuleType.BILLING);
  const readable = () => {
    scope.onCollect = ({ complete }) => complete({ kind: 'reading', value: String(counter) });
  };
  const unreadable = () => {
    scope.onCollect = async () => {
      throw new Error('meter offline');
    };
  };

  async function setUpMeter(maxParallelSessions = 1, allocation: MeterAllocationKind = 'shared', rate = RATE) {
    await scope.seedMeter({}, { finalAttempts: 1, finalRetryDelaySeconds: 0 });
    await scope.source.getRepository(ResourceMeter).update(1, { allocation });
    await scope.metering.setRate(1, 1, rate);
    await scope.source.getRepository(Resource).update(1, { maxParallelSessions });
    counter = 100;
    scope.onStart = ({ complete }) => complete({ kind: 'ready', baseline: { value: String(counter) } });
    readable();
  }

  const start = (user = 0) => scope.usage.startSession(1, scope.users[user], { projectId: 1 });
  const switchProject = (projectId = 2) =>
    scope.usage.switchSessionProject(1, scope.users[0], { mode: ProjectChangeMode.SPLIT, projectId });
  const end = (user = 0) => scope.usage.endSession(1, scope.users[user], {});
  const billOf = (resourceUsageId: number) =>
    scope.source.getRepository(BillingTransaction).findOneBy({ resourceUsageId });
  const charged = async (usageId: number) => Math.abs((await scope.items(usageId)).transaction.amount);
  const openSegment = () => scope.source.getRepository(ResourceMeteringSegment).findOneByOrFail({ status: 'open' });
  const openParticipants = async () => (await openSegment()).participants.map(({ usageId }) => usageId);
  const measured = async (usageId: number) => {
    const { status, consumedValue, chargeCredits } = await scope.sessionOf(usageId);
    return { status, consumedValue, credits: Number(chargeCredits) };
  };

  /** 2 units by the first person alone, then 4 by both so far. */
  async function twoPeople() {
    await setUpMeter(2);
    const a = await start(0);
    counter = 102;
    const b = await start(1);
    counter = 106;
    return { a, b };
  }

  describe('a shared meter that cannot be read at a project switch', () => {
    it('does not refuse a switch to a part without billing, which takes the place in the open segment', async () => {
      const { a, b } = await twoPeople();
      setBilling(false);
      unreadable();

      const continuation = await switchProject();

      expect(await scope.sessionOf(continuation.id)).toMatchObject({
        status: Active,
        accounting: 'segmented',
        creditsPerUnit: 0,
      });
      expect(await openParticipants()).toEqual([continuation.id, b.id]);
      // The 2 units of the segment that is closed.
      expect(await measured(a.id)).toEqual({ status: Settled, consumedValue: units(2), credits: 0 });
      readable();
      counter = 110;
      await end(0);
      setBilling(true);
      counter = 113;
      await end(1);

      // What is unread at the switch is counted after it, so the other person pays the same as without a switch.
      expect(await measured(continuation.id)).toEqual({ status: Settled, consumedValue: units(4), credits: 0 });
      expect(await charged(b.id)).toBe((4 + 3) * RATE);
      expect([await billOf(a.id), await billOf(continuation.id)]).toEqual([null, null]);
    });

    it('refuses a switch to a part with billing, and the session keeps its place', async () => {
      setBilling(false);
      const { a, b } = await twoPeople();
      setBilling(true);
      unreadable();

      await expect(switchProject()).rejects.toThrow('METER_SWITCH_FAILED');

      expect(await scope.source.getRepository(ResourceMeteringSession).count()).toBe(2);
      expect(await scope.sessionOf(a.id)).toMatchObject({ status: Active, creditsPerUnit: 0 });
      expect(await openParticipants()).toEqual([a.id, b.id]);

      readable();
      const continuation = await switchProject();
      counter = 110;
      await end(0);
      await end(1);
      expect(await measured(a.id)).toEqual({ status: Settled, consumedValue: units(2 + 2), credits: 0 });
      expect(await measured(continuation.id)).toEqual({ status: Settled, consumedValue: units(2), credits: 2 * RATE });
      expect(await charged(continuation.id)).toBe(2 * RATE);
      expect([await billOf(a.id), await billOf(b.id)]).toEqual([null, null]);
    });
  });

  describe('the consumption of a session that is not charged', () => {
    it('is its share of a shared meter, while others still run and for the last one', async () => {
      const { a, b } = await twoPeople();
      setBilling(false);

      await end(0);

      expect(await measured(a.id)).toEqual({ status: Settled, consumedValue: units(2 + 2), credits: 0 });
      expect(await openParticipants()).toEqual([b.id]);
      counter = 110;
      await end(1);
      expect(await measured(b.id)).toEqual({ status: Settled, consumedValue: units(2 + 4), credits: 0 });
      expect(await scope.source.getRepository(BillingTransaction).count()).toBe(0);
    });

    it.each<[string, number, MeterAllocationKind]>([
      ['a machine for one person', 1, 'shared'],
      ['a shared machine with one person', 2, 'shared'],
      ['a measuring point of its own', 2, 'per-session'],
    ])('is the whole total on %s', async (_name, limit, allocation) => {
      await setUpMeter(limit, allocation);
      const { id } = await start();
      counter = 107;
      setBilling(false);

      await end();

      expect(await measured(id)).toEqual({ status: Settled, consumedValue: units(7), credits: 0 });
      expect(await billOf(id)).toBeNull();
    });
  });

  describe('a reading that arrives after the session ended', () => {
    it('is not booked while billing is missing, and can be once it is back', async () => {
      await setUpMeter();
      const { id } = await start();
      unreadable();
      const ended = await end();
      const session = await scope.sessionOf(id);
      expect(session.status).toBe(Pending);
      counter = 105;
      scope.onCollect = ({ complete }) =>
        complete({ kind: 'reading', value: String(counter), observedAt: ended.endTime?.toISOString() });
      setBilling(false);

      await scope.metering.retrySettlement(1, session.id, scope.users[0].id);

      expect((await scope.sessionOf(id)).status).toBe(Pending);
      expect((await scope.correctionsOf(id)).corrections).toEqual([]);

      setBilling(true);
      await scope.metering.retrySettlement(1, session.id, scope.users[0].id);
      expect(await measured(id)).toEqual({ status: Settled, consumedValue: units(5), credits: 5 * RATE });
      expect((await scope.correctionsOf(id)).corrections).toEqual([expect.objectContaining({ amount: -5 * RATE })]);
    });

    it('closes the shared segment but books no share of it while billing is missing', async () => {
      const { a, b } = await twoPeople();
      unreadable();
      await end(0);
      const session = await scope.sessionOf(a.id);
      expect(session.status).toBe(Pending);
      readable();
      counter = 110;
      setBilling(false);

      // The other person's stop closes the segment both are in, which settles whoever waited for it.
      await end(1);

      expect(await scope.source.getRepository(ResourceMeteringSegment).countBy({ status: 'open' })).toBe(0);
      expect((await scope.sessionOf(a.id)).status).toBe(Pending);
      await scope.metering.retrySettlement(1, session.id, scope.users[0].id);
      expect((await scope.sessionOf(a.id)).status).toBe(Pending);
      expect((await scope.correctionsOf(a.id)).corrections).toEqual([]);

      setBilling(true);
      await scope.metering.retrySettlement(1, session.id, scope.users[0].id);
      expect(await measured(a.id)).toEqual({ status: Settled, consumedValue: units(2 + 4), credits: 6 * RATE });
      expect((await scope.correctionsOf(a.id)).corrections).toEqual([expect.objectContaining({ amount: -6 * RATE })]);
      expect(await billOf(b.id)).toBeNull();
    });
  });

  it('does not round a charged part together with parts before one without billing', async () => {
    // One credit per unit, so that only the rounding decides.
    await setUpMeter(1, 'shared', 1);
    const first = await start();
    counter = 100.6;
    setBilling(false);
    const second = await switchProject(2);
    setBilling(true);
    const third = await switchProject(1);
    counter = 101.2;
    await end();

    expect([await billOf(first.id), await billOf(second.id)]).toEqual([null, null]);
    // 0.6 units round to 1 credit. Rounded with the 0.6 units before, which nobody paid, they would add none to it.
    expect(await measured(third.id)).toEqual({ status: Settled, consumedValue: units(0.6), credits: 1 });
    expect(await charged(third.id)).toBe(1);
  });
});
