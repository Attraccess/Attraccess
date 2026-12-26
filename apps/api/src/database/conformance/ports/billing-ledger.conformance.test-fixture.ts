import { BillingTransactionStatus } from '@attraccess/application-models';
import { BadRequestException } from '@nestjs/common';
import { BillableUsage } from '../../../billing/charges/billable-usage';
import { BillingService } from '../../../billing/charges/billing.service';
import { BillingTransactionNotCompletedException } from '../../../billing/errors/billing-transaction-not-completed.error';
import { BillingTransactionNotFoundException } from '../../../billing/errors/billing-transaction-not-found.error';
import { InsufficientBalanceError } from '../../../billing/errors/insufficient-balance.error';
import { RefundAmountHigherThanTransactionAmountException } from '../../../billing/errors/refund-amount-higher-than-transaction-amount.error';
import type { BillingTransactionContext } from '../../../billing/ports/billing-ledger.port';
import { LiveNotificationsService } from '../../../billing/live-notifications/live-notifications.service';
import { UserNotFoundException } from '../../../exceptions/user.notFound.exception';
import type { PortBackendFixture, PortConnection, PortDatabase, SeededMember } from './port-fixture';

interface BillingConnection {
  ports: PortConnection;
  service: BillingService;
  mail: { sendResourceUsageBillingSummaryEmail: jest.Mock };
}

/** The application's billing service on the ports of one connection, with its non-persistence collaborators faked. */
function billingOn(ports: PortConnection): BillingConnection {
  const mail = { sendResourceUsageBillingSummaryEmail: jest.fn().mockResolvedValue(undefined) };
  const service = new BillingService(
    ports.billingLedger,
    ports.billingConfiguration,
    new LiveNotificationsService(ports.billingLedger),
    { getNodes: async () => [] } as never,
    mail as never,
    { emit: jest.fn() } as never,
    { billingTransactionsTotal: { inc: jest.fn() }, billingTransactionAmount: { observe: jest.fn() } } as never,
    ports.audit,
    ports.unitOfWork,
  );
  return { ports, service, mail };
}

/** The usage {@link PortDatabase.seedFinishedUsage} stored, as the billing service charges it (25 credits). */
const billable = (member: SeededMember, usageId: number): BillableUsage => ({
  id: usageId,
  userId: member.userId,
  startTime: new Date('2026-11-13T09:00:00.000Z'),
  endTime: new Date('2026-11-13T09:10:00.000Z'),
  resource: { id: member.resourceId },
  user: { billingFactor: 100 },
  sessionDurationCreditsPerMinute: 2,
  operatingDurationCreditsPerMinute: 0,
  creditsPerUsage: 5,
});

/** Resolves after `promise` settled, or reports that it was still pending after `ms`. */
const settlesWithin = (promise: Promise<unknown>, ms: number) =>
  Promise.race([promise.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms))]);

/**
 * The BillingLedgerStore contract every backend must meet across independent connections: balances are exact under
 * concurrent writers, a usage is charged once, and the ledger takes part in the caller's unit of work.
 */
export function describeBillingLedgerConformance(fixture: PortBackendFixture): void {
  describe(`BillingLedgerStore conformance on ${fixture.name}`, () => {
    let db: PortDatabase;
    let main: BillingConnection;
    let other: BillingConnection;

    beforeAll(async () => {
      db = await fixture.create();
      main = billingOn(await db.connect());
      other = billingOn(await db.connect());
    }, 120_000);

    afterAll(async () => {
      await db.close();
    });

    const balanceOf = async (userId: number) => (await main.ports.billingLedger.getBalance(userId)) as number;
    const topUp = (userId: number, amount: number, context?: BillingTransactionContext) =>
      main.ports.billingLedger.insertTransaction(
        { userId, amount, status: BillingTransactionStatus.Completed },
        { context },
      );

    /** Writes with `book` in a unit of work on the main connection that stays open until the returned release. */
    async function holdOpen(book: (scope: BillingTransactionContext) => Promise<unknown>) {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let entered!: () => void;
      const opened = new Promise<void>((resolve) => (entered = resolve));
      const unit = main.ports.unitOfWork.run(async (scope) => {
        await book(scope);
        entered();
        await gate;
      });
      await Promise.race([
        opened,
        unit.then(() => Promise.reject(new Error('The held unit of work ended before it was open'))),
      ]);
      return { release, unit };
    }

    it('reads the balance a caller transaction has not committed yet', async () => {
      const { userId } = await db.seedMember('inside');

      await main.ports.unitOfWork.run(async (scope) => {
        await main.ports.billingLedger.insertTransaction(
          { userId, amount: 40, status: BillingTransactionStatus.Completed },
          { context: scope },
        );
        expect(await main.ports.billingLedger.getBalance(userId, scope)).toBe(40);
      });
      expect(await balanceOf(userId)).toBe(40);

      // Rolled back, the uncommitted transaction leaves the balance as it was.
      await expect(
        main.ports.unitOfWork.run(async (scope) => {
          await main.ports.billingLedger.insertTransaction(
            { userId, amount: 5, status: BillingTransactionStatus.Completed },
            { context: scope },
          );
          expect(await main.ports.billingLedger.getBalance(userId, scope)).toBe(45);
          throw new Error('abort');
        }),
      ).rejects.toThrow('abort');
      expect(await balanceOf(userId)).toBe(40);
    });

    it('keeps the balance exact when independent connections add to the same account at once', async () => {
      const { userId } = await db.seedMember('race');
      const writers = [main, other];

      await Promise.all(
        Array.from({ length: 30 }, (_, index) =>
          writers[index % 2].ports.billingLedger.insertTransaction({
            userId,
            amount: 3,
            status: BillingTransactionStatus.Completed,
          }),
        ),
      );

      expect(await balanceOf(userId)).toBe(90);
      expect(await db.countUserTransactions(userId)).toBe(30);
    }, 60_000);

    it('joins the caller unit of work: nothing persists or is published when it rolls back', async () => {
      const member = await db.seedMember('joined');
      const usageId = await db.seedFinishedUsage(member);
      const effect = jest.fn();

      await expect(
        main.ports.unitOfWork.run(async (scope) => {
          await main.service.chargeForResourceUsage(billable(member, usageId), scope);
          scope.afterCommit(effect);
          throw new Error('abort the lifecycle');
        }),
      ).rejects.toThrow('abort the lifecycle');

      expect(await db.countUsageTransactions(usageId)).toBe(0);
      expect(effect).not.toHaveBeenCalled();
      expect(main.mail.sendResourceUsageBillingSummaryEmail).not.toHaveBeenCalled();
    });

    it('charges a usage exactly once when two connections settle it at the same time', async () => {
      const member = await db.seedMember('dup');
      const usageId = await db.seedFinishedUsage(member);
      await topUp(member.userId, 100);

      const outcomes = await Promise.allSettled([
        main.service.chargeForResourceUsage(billable(member, usageId)),
        other.service.chargeForResourceUsage(billable(member, usageId)),
      ]);

      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      const rejected = outcomes.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(BadRequestException);
      expect(await db.countUsageTransactions(usageId)).toBe(1);
      expect(await balanceOf(member.userId)).toBe(75);
    }, 60_000);

    it('discards the pending bill of a usage without any charge once, when two connections settle it at the same time', async () => {
      const member = await db.seedMember('free');
      const usageId = await db.seedFinishedUsage(member);
      const free: BillableUsage = {
        ...billable(member, usageId),
        sessionDurationCreditsPerMinute: 0,
        creditsPerUsage: 0,
      };
      await main.service.handleResourceUsageStart(member.resourceId, free, { id: member.userId });
      expect(await db.countUsageTransactions(usageId)).toBe(1);

      const outcomes = await Promise.all([
        main.service.chargeForResourceUsage(free),
        other.service.chargeForResourceUsage(free),
      ]);

      expect(outcomes).toEqual([undefined, undefined]);
      expect(await db.countUsageTransactions(usageId)).toBe(0);
      expect(await balanceOf(member.userId)).toBe(0);
    }, 60_000);

    describe('refunds', () => {
      it('adds sequential refunds up and rejects the one that exceeds the transaction', async () => {
        const { userId } = await db.seedMember('refund-seq');
        const original = await topUp(userId, 50);

        expect(await main.service.getRefundableAmount(original)).toBe(50);
        await main.service.refundTransaction(userId, original.id, { amount: 30 });
        expect(await other.service.getRefundableAmount(original)).toBe(20);
        await other.service.refundTransaction(userId, original.id, { amount: 20 });
        expect(await main.service.getRefundableAmount(original)).toBe(0);
        await expect(main.service.refundTransaction(userId, original.id, { amount: 1 })).rejects.toBeInstanceOf(
          RefundAmountHigherThanTransactionAmountException,
        );

        expect(await balanceOf(userId)).toBe(0);
        expect(await db.countUserTransactions(userId)).toBe(3);
      });

      it('refunds a charge with the opposite sign and limits it the same way', async () => {
        const { userId } = await db.seedMember('refund-charge');
        const original = await topUp(userId, -40);

        const refund = await main.service.refundTransaction(userId, original.id, { amount: 25 });
        await expect(other.service.refundTransaction(userId, original.id, { amount: 16 })).rejects.toBeInstanceOf(
          RefundAmountHigherThanTransactionAmountException,
        );
        await other.service.refundTransaction(userId, original.id, { amount: 15 });

        expect(refund).toMatchObject({ userId, amount: 25, refundOfId: original.id });
        expect(await balanceOf(userId)).toBe(0);
        expect(await db.countUserTransactions(userId)).toBe(3);
      });

      it('rejects a refund of a transaction that does not exist as not found', async () => {
        await expect(main.service.refundTransaction(1, 2_000_000_000, { amount: 1 })).rejects.toBeInstanceOf(
          BillingTransactionNotFoundException,
        );
      });

      it('never refunds more than the transaction when connections refund it at the same time', async () => {
        const { userId } = await db.seedMember('refund-race');
        const original = await topUp(userId, 50);
        const writers = [main, other];

        const outcomes = await Promise.allSettled(
          Array.from({ length: 5 }, (_, index) =>
            writers[index % 2].service.refundTransaction(userId, original.id, { amount: 20 }),
          ),
        );

        const rejected = outcomes.filter((outcome) => outcome.status === 'rejected') as PromiseRejectedResult[];
        expect(outcomes.length - rejected.length).toBe(2);
        for (const { reason } of rejected) {
          expect(reason).toBeInstanceOf(RefundAmountHigherThanTransactionAmountException);
        }
        expect(await balanceOf(userId)).toBe(10);
        expect(await db.countUserTransactions(userId)).toBe(3);
      }, 60_000);

      // The bill of a running session is pending with amount 0: the status is refused before the amount.
      it.each([
        [BillingTransactionStatus.Pending, 50],
        [BillingTransactionStatus.Failed, 50],
        [BillingTransactionStatus.Pending, 0],
      ])('refuses to refund a %s transaction of %s and leaves everything as it was', async (status, amount) => {
        const { userId } = await db.seedMember(`refund-${status}-${amount}`);
        const original = await main.ports.billingLedger.insertTransaction({ userId, amount, status });
        const record = jest.spyOn(main.ports.audit, 'record');
        try {
          await expect(main.service.refundTransaction(userId, original.id, { amount: 20 })).rejects.toBeInstanceOf(
            BillingTransactionNotCompletedException,
          );
          expect(record).not.toHaveBeenCalled();
        } finally {
          record.mockRestore();
        }
        expect(await balanceOf(userId)).toBe(0);
        expect(await db.countUserTransactions(userId)).toBe(1);
      });

      it('refunds a failed transaction once it was completed later', async () => {
        const { userId } = await db.seedMember('refund-late');
        const original = await main.ports.billingLedger.insertTransaction({
          userId,
          amount: 50,
          status: BillingTransactionStatus.Failed,
        });
        await main.ports.billingLedger.updateTransactionStatus(
          original.id,
          BillingTransactionStatus.Failed,
          BillingTransactionStatus.Completed,
        );

        await other.service.refundTransaction(userId, original.id, { amount: 50 });

        expect(await balanceOf(userId)).toBe(0);
        expect(await db.countUserTransactions(userId)).toBe(2);
      });

      it('records the refund audit inside the refund transaction: a failed audit leaves no refund', async () => {
        const { userId } = await db.seedMember('refund-audit');
        const original = await topUp(userId, 50);
        const record = jest.spyOn(main.ports.audit, 'record');
        const openWhenRecorded: boolean[] = [];
        try {
          record.mockImplementation(async (_event, scope) => {
            openWhenRecorded.push(Boolean(scope?.isOpen));
            return {} as never;
          });
          record.mockRejectedValueOnce(new Error('audit store down'));
          await expect(main.service.refundTransaction(userId, original.id, { amount: 20 })).rejects.toThrow(
            'audit store down',
          );
          expect(await balanceOf(userId)).toBe(50);
          expect(await db.countUserTransactions(userId)).toBe(1);

          await main.service.refundTransaction(userId, original.id, { amount: 20 });
          expect(record.mock.calls[1][0]).toMatchObject({
            details: expect.objectContaining({ source: 'refund', amount: -20 }),
          });
          expect(openWhenRecorded).toEqual([true]);
          expect(await balanceOf(userId)).toBe(30);
        } finally {
          record.mockRestore();
        }
      });
    });

    describe('manual transactions', () => {
      /** Joins the unit of work it runs in, like every write of the ledger. */
      const bookManually = (userId: number, amount: number) =>
        main.ports.billingLedger.insertManualTransaction({
          userId,
          initiatorId: userId,
          amount,
          failOnInsufficientBalance: true,
        });

      it('checks the balance a charge that is being booked leaves behind', async () => {
        const { userId } = await db.seedMember('charge-wait');
        await topUp(userId, 100);
        const { release, unit } = await holdOpen(() => bookManually(userId, -80));
        const charge = other.service.createManualTransaction(userId, userId, -80);
        const refused = expect(charge).rejects.toBeInstanceOf(InsufficientBalanceError);
        try {
          expect(
            await settlesWithin(
              charge.catch(() => undefined),
              1_000,
            ),
          ).toBe(false);
        } finally {
          release();
          await unit;
        }

        await refused;
        expect(await balanceOf(userId)).toBe(20);
        expect(await db.countUserTransactions(userId)).toBe(2);
      }, 30_000);

      it('lets only one of two charges at once spend the same money', async () => {
        const { userId } = await db.seedMember('charge-race');
        await topUp(userId, 100);

        const outcomes = await Promise.allSettled([
          main.service.createManualTransaction(userId, userId, -80),
          other.service.createManualTransaction(userId, userId, -80),
        ]);

        expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
        const rejected = outcomes.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult;
        expect(rejected.reason).toBeInstanceOf(InsufficientBalanceError);
        expect(await balanceOf(userId)).toBe(20);
        expect(await db.countUserTransactions(userId)).toBe(2);
      }, 30_000);

      it('charges down to exactly zero, and below only when an overdraft is allowed', async () => {
        const { userId } = await db.seedMember('charge-zero');
        await topUp(userId, 30);

        await main.service.createManualTransaction(userId, userId, -30);
        await expect(main.service.createManualTransaction(userId, userId, -1)).rejects.toBeInstanceOf(
          InsufficientBalanceError,
        );
        await main.service.createManualTransaction(userId, userId, -5, false);
        await main.service.createManualTransaction(userId, userId, 2);

        expect(await balanceOf(userId)).toBe(-3);
        expect(await db.countUserTransactions(userId)).toBe(4);
      });

      it('does not make a charge wait for a booking on another account', async () => {
        const held = await db.seedMember('charge-held');
        const free = await db.seedMember('charge-free');
        await topUp(free.userId, 10);
        const { release, unit } = await holdOpen(() => bookManually(held.userId, 1));
        try {
          const charge = other.service.createManualTransaction(free.userId, free.userId, -10);
          expect(await settlesWithin(charge, 2_000)).toBe(true);
          await charge;
        } finally {
          release();
          await unit;
        }
        expect(await balanceOf(free.userId)).toBe(0);
      }, 30_000);

      it('does not wait for another write that only references the account', async () => {
        const { userId } = await db.seedMember('charge-referenced');
        const { release, unit } = await holdOpen((context) =>
          main.ports.billingLedger.insertTransaction(
            { userId, amount: 5, status: BillingTransactionStatus.Pending },
            { context },
          ),
        );
        try {
          expect(await settlesWithin(other.service.createManualTransaction(userId, userId, 10), 2_000)).toBe(true);
        } finally {
          release();
          await unit;
        }
        expect(await balanceOf(userId)).toBe(10);
      }, 30_000);

      it('stores who booked what for whom', async () => {
        const { userId } = await db.seedMember('booked-for');
        const { userId: initiatorId } = await db.seedMember('booked-by');

        const { id } = await main.service.createManualTransaction(userId, initiatorId, 12);

        expect(await other.ports.billingLedger.findTransactionRecord(id)).toMatchObject({
          userId,
          initiatorId,
          amount: 12,
          status: BillingTransactionStatus.Completed,
        });
      });

      it('rejects a booking for a user that does not exist', async () => {
        await expect(main.service.createManualTransaction(2_000_000_000, 1, 5)).rejects.toBeInstanceOf(
          UserNotFoundException,
        );
      });
    });

    describe('independent accounts are not forced through an application-wide lock', () => {
      it("reads another account's balance on a second connection while a unit of work is open", async () => {
        const held = await db.seedMember('held-reader');
        const free = await db.seedMember('free-reader');
        await other.ports.billingLedger.insertTransaction({
          userId: free.userId,
          amount: 9,
          status: BillingTransactionStatus.Completed,
        });
        const { release, unit } = await holdOpen((scope) => topUp(held.userId, 1, scope));
        try {
          const read = other.ports.billingLedger.getBalance(free.userId);
          expect(await settlesWithin(read, 2_000)).toBe(true);
          expect(await read).toBe(9);
        } finally {
          release();
          await unit;
        }
        expect(await balanceOf(held.userId)).toBe(1);
      });

      it('commits a unit of work on another account on a second connection while the first one is open', async () => {
        const held = await db.seedMember('held-writer');
        const free = await db.seedMember('free-writer');
        const { release, unit } = await holdOpen((scope) => topUp(held.userId, 1, scope));
        try {
          const write = other.ports.unitOfWork.run((scope) =>
            other.ports.billingLedger.insertTransaction(
              { userId: free.userId, amount: 4, status: BillingTransactionStatus.Completed },
              { context: scope },
            ),
          );
          expect(await settlesWithin(write, 2_000)).toBe(true);
        } finally {
          release();
          await unit;
        }
        expect([await balanceOf(held.userId), await balanceOf(free.userId)]).toEqual([1, 4]);
      });

      it('lets the second account commit once the first unit of work finished, without a deadlock', async () => {
        const held = await db.seedMember('held-queued');
        const free = await db.seedMember('free-queued');
        const { release, unit } = await holdOpen((scope) => topUp(held.userId, 1, scope));
        const write = other.ports.unitOfWork.run((scope) =>
          other.ports.billingLedger.insertTransaction(
            { userId: free.userId, amount: 4, status: BillingTransactionStatus.Completed },
            { context: scope },
          ),
        );
        release();
        await Promise.all([unit, write]);
        expect([await balanceOf(held.userId), await balanceOf(free.userId)]).toEqual([1, 4]);
      }, 30_000);
    });
  });
}
