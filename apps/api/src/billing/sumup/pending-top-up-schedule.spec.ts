import { BillingTransactionRecord } from '@attraccess/application-models';
import { PendingTopUpSchedule } from './pending-top-up-schedule';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = new Date('2026-12-23T12:00:00.000Z').getTime();

const topUp = (id: number, age: number) => ({ id, createdAt: new Date(NOW - age) }) as BillingTransactionRecord;

describe('PendingTopUpSchedule', () => {
  let schedule: PendingTopUpSchedule;
  beforeEach(() => (schedule = new PendingTopUpSchedule()));

  const due = (pending: BillingTransactionRecord[], now = NOW) => schedule.due(pending, now).map(({ id }) => id);

  it('counts a top-up of exactly 15 minutes as fresh, and an older one not', () => {
    const pending = [topUp(1, 15 * MINUTE), topUp(2, 15 * MINUTE + 1)];
    pending.forEach(({ id }) => schedule.attempted(id, NOW));

    expect(due(pending)).toEqual([1]);
  });

  it('takes old ones never asked about first, then those waiting longest', () => {
    const pending = [topUp(1, 9 * HOUR), topUp(2, 8 * HOUR), topUp(3, 7 * HOUR), topUp(4, 6 * HOUR), topUp(5, MINUTE)];
    schedule.attempted(1, NOW - 2 * HOUR);
    schedule.attempted(2, NOW - 3 * HOUR);

    expect(due(pending)).toEqual([5, 3, 4, 2, 1]);
  });

  it('forgets a top-up that is no longer pending', () => {
    const old = topUp(1, HOUR);
    schedule.attempted(old.id, NOW);
    expect(due([old])).toEqual([]);

    due([]);

    expect(due([old])).toEqual([1]);
  });
});
