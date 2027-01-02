import {
  BillingTransactionStatus,
  ProjectSwitchCharging,
  ResourceMeteringSessionStatus,
  type BillingTransactionDetail,
  type BillingTransactionRecord,
  type BillingTransactionSortField,
  type ListSort,
  type SwitchedSessionCharge,
  type UsageReceiptSource,
} from '@attraccess/application-models';
import { BillingTransaction, BillingTransactionItem, ResourceUsage, User } from '@attraccess/database-entities';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Not, Raw, Repository } from 'typeorm';
import { AUDIT_RECORDER, type AuditRecorder } from '../../../audit/recorder/audit-event';
import {
  BillingAuditFactory,
  BillingLedgerStore,
  BillingTransactionContext,
  NewBillingTransaction,
  NewRefund,
  RefundOutcome,
  NewManualTransaction,
  ManualTransactionOutcome,
  SettleUsageChargeInput,
  ContinuedUsagePart,
  RunningUsagePricing,
} from '../../../billing/ports/billing-ledger.port';
import { findSwitchedSessionCharge } from './switched-session-queries';
import { signedRefundAmount } from '../../../billing/accounting/refund-amount';
import { TransactionContextResolver } from '../transaction-context';
import { toTransactionDetail, toTransactionRecord, toUsageReceipt } from './billing-mappers';
import { findListSortOrder } from '../find-list-sort';
import { findRelations } from '../find-options';

/** The line the billing factor adds to a bill; it is no charge of its own. */
const BILLING_FACTOR_ITEM = 'BILLING_FACTOR';

/** SQL: the usage has a price. */
const hasPrice = (usage: string) => `(
  "${usage}"."creditsPerUsage" IS DISTINCT FROM 0
  OR "${usage}"."sessionDurationCreditsPerMinute" IS DISTINCT FROM 0
  OR "${usage}"."operatingDurationCreditsPerMinute" IS DISTINCT FROM 0
  OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE("${usage}"."meterRates", '[]'::jsonb)) "meter"
    WHERE ("meter"->>'creditsPerUnit')::numeric > 0
  )
)`;

/**
 * SQL: the usage `part` has neither a price nor a bill. Before a part with a price it started while billing was
 * missing, so the later parts are not rounded with it. Between free parts it is only free: a free part without billing
 * items loses its bill when it is settled.
 */
const IS_UNBILLED = `(
  NOT ${hasPrice('part')}
  AND NOT EXISTS (SELECT 1 FROM "billing_transaction" "own" WHERE "own"."resourceUsageId" = "part"."id")
)`;

const DETAIL_RELATIONS = ['initiator', 'resourceUsage', 'resourceUsage.resource', 'refundOf', 'items'];

@Injectable()
export class TypeOrmBillingLedgerStore implements BillingLedgerStore {
  constructor(
    @InjectRepository(BillingTransaction) private readonly transactions: Repository<BillingTransaction>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly contexts: TransactionContextResolver,
  ) {}

  async getBalance(userId: number, context?: BillingTransactionContext): Promise<number | null> {
    const user = await this.contexts.manager(context).getRepository(User).findOneBy({ id: userId });
    return user ? user.creditBalance : null;
  }

  async findTransactionIdForUsage(usageId: number, userId: number): Promise<number | null> {
    const transaction = await this.transactions.findOne({
      where: { resourceUsageId: usageId, userId },
      select: { id: true },
    });
    return transaction?.id ?? null;
  }

  async listTransactionsForUser(
    userId: number,
    { page, limit }: { page: number; limit: number },
    sort: ListSort<BillingTransactionSortField> = {},
  ): Promise<{ transactions: BillingTransactionDetail[]; total: number }> {
    const [rows, total] = await this.transactions.findAndCount({
      where: { userId },
      skip: (page - 1) * limit,
      take: limit,
      relations: findRelations(DETAIL_RELATIONS),
      order: findListSortOrder<BillingTransaction, BillingTransactionSortField>(sort, {
        id: 'id',
        createdAt: 'createdAt',
        status: 'status',
        amount: 'amount',
      }) ?? { createdAt: 'DESC', id: 'DESC' },
    });
    return { transactions: rows.map(toTransactionDetail), total };
  }

  async findTransactionDetail(transactionId: number, ownerId?: number): Promise<BillingTransactionDetail | null> {
    const row = await this.transactions.findOne({
      where: { id: transactionId, userId: ownerId },
      relations: findRelations(DETAIL_RELATIONS),
    });
    return row ? toTransactionDetail(row) : null;
  }

  async findTransactionWithItems(transactionId: number): Promise<BillingTransactionRecord | null> {
    const row = await this.transactions.findOne({ where: { id: transactionId }, relations: { items: true } });
    return row ? toTransactionRecord(row) : null;
  }

  async findCompletedUsageCharge(usageId: number, userId: number): Promise<BillingTransactionRecord | null> {
    const row = await this.transactions.findOneBy({
      resourceUsageId: usageId,
      userId,
      status: BillingTransactionStatus.Completed,
    });
    return row ? toTransactionRecord(row) : null;
  }

  /**
   * Inside a unit of work the usage's bill row is locked (FOR NO KEY UPDATE) until commit before it is read: two
   * settlements of one usage queue on it, and the second one reads the committed bill (and refuses to charge again)
   * instead of posting the charge or adding its items twice. A usage without a bill yet is protected by the unique
   * index on the usage reference. The user's balance is maintained by a database trigger with row level updates, so
   * it is never read and written back.
   */
  private async lockBillOfUsage(manager: EntityManager, usageId: number): Promise<void> {
    await manager
      .createQueryBuilder(BillingTransaction, 'bill')
      .select('bill.id')
      .where('bill.resourceUsageId = :usageId', { usageId })
      .setLock('for_no_key_update')
      .getMany();
  }

  async hasCompletedChargeForUsage(usageId: number, context?: BillingTransactionContext): Promise<boolean> {
    const manager = this.contexts.manager(context);
    if (context) await this.lockBillOfUsage(manager, usageId);
    const row = await manager.findOneBy(BillingTransaction, {
      resourceUsageId: usageId,
      status: BillingTransactionStatus.Completed,
    });
    return Boolean(row);
  }

  async findContinuedUsageParts(usageId: number, context: BillingTransactionContext): Promise<ContinuedUsagePart[]> {
    const rows: (Omit<ContinuedUsagePart, 'grossCredits'> & { grossCredits: string })[] = await this.contexts
      .manager(context)
      .query(
        `WITH RECURSIVE "chain" AS (
           SELECT "part"."id", "part"."previousUsageId", "part"."startTime",
                  "part"."attributedOperatingDurationInMinutes", "part"."projectSwitchCharging", 1 AS "depth",
                  ${hasPrice('part')} AS "hasPrice"
           FROM "resource_usage" "part"
           WHERE "part"."id" = $1 AND NOT (${IS_UNBILLED} AND EXISTS (
             SELECT 1 FROM "resource_usage" "next" WHERE "next"."previousUsageId" = $1 AND ${hasPrice('next')}
           ))
           UNION ALL
           SELECT "part"."id", "part"."previousUsageId", "part"."startTime",
                  "part"."attributedOperatingDurationInMinutes", "part"."projectSwitchCharging", "chain"."depth" + 1,
                  ${hasPrice('part')}
           FROM "resource_usage" "part"
           JOIN "chain" ON "part"."id" = "chain"."previousUsageId"
           WHERE "chain"."projectSwitchCharging" = $2 AND NOT (${IS_UNBILLED} AND "chain"."hasPrice")
         )
         SELECT "chain"."startTime", "chain"."attributedOperatingDurationInMinutes", "chain"."projectSwitchCharging",
           (SELECT COALESCE(SUM("item"."unitPrice" * "item"."quantity"), 0)::text
            FROM "billing_transaction" "bill"
            JOIN "billing_transaction_item" "item" ON "item"."billingTransactionId" = "bill"."id"
            WHERE "bill"."resourceUsageId" = "chain"."id"
              AND NOT ("item"."name" = $3 AND "item"."meterQuantity" IS NULL
                       AND "item"."meterCreditsPerUnit" IS NULL)) AS "grossCredits"
         FROM "chain" ORDER BY "chain"."depth"`,
        [usageId, ProjectSwitchCharging.CONTINUE, BILLING_FACTOR_ITEM],
      );
    return rows.map((row) => ({ ...row, grossCredits: BigInt(row.grossCredits) }));
  }

  async findRunningUsagePricing(
    usageId: number,
    context: BillingTransactionContext,
  ): Promise<RunningUsagePricing | null> {
    return this.contexts.manager(context).findOne(ResourceUsage, {
      where: { id: usageId, endTime: IsNull() },
      select: {
        id: true,
        userId: true,
        resourceId: true,
        startTime: true,
        previousUsageId: true,
        projectSwitchCharging: true,
        creditsPerUsage: true,
        sessionDurationCreditsPerMinute: true,
        operatingDurationCreditsPerMinute: true,
      },
    });
  }

  findSwitchedSessionCharge(usageId: number, userId: number): Promise<SwitchedSessionCharge | null> {
    return findSwitchedSessionCharge(this.transactions.manager, usageId, userId);
  }

  async findUsageTransaction(
    usageId: number,
    context?: BillingTransactionContext,
  ): Promise<BillingTransactionRecord | null> {
    const manager = this.contexts.manager(context);
    if (context) await this.lockBillOfUsage(manager, usageId);
    const row = await manager.findOne(BillingTransaction, {
      where: { resourceUsageId: usageId },
      relations: { items: true },
    });
    return row ? toTransactionRecord(row) : null;
  }

  hasUsageTransaction(usageId: number, context?: BillingTransactionContext): Promise<boolean> {
    return this.contexts.manager(context).existsBy(BillingTransaction, { resourceUsageId: usageId });
  }

  async insertTransaction(
    input: NewBillingTransaction,
    options: { context?: BillingTransactionContext; audit?: BillingAuditFactory } = {},
  ): Promise<BillingTransactionRecord> {
    const manager = this.contexts.manager(options.context);
    const saved = await manager.getRepository(BillingTransaction).save({ ...input });
    if (options.audit) {
      // Inside a caller's transaction the audit row commits or rolls back with the transaction it describes.
      await this.audit.record(options.audit(saved.id), options.context);
    }
    return toTransactionRecord(saved as BillingTransaction);
  }

  /**
   * The user row is locked FOR NO KEY UPDATE, not FOR UPDATE: inserts take a KEY SHARE lock on users through their
   * foreign keys, which FOR UPDATE would block. The balance is read by the locking query itself, so a charge that
   * waited sees what the earlier one committed.
   */
  insertManualTransaction(input: NewManualTransaction): Promise<ManualTransactionOutcome> {
    return this.contexts.run(undefined, async (manager) => {
      const user = await manager.findOne(User, {
        where: { id: input.userId },
        select: { id: true, creditBalance: true },
        lock: { mode: 'for_no_key_update' },
      });
      if (!user) return { status: 'not-found' };
      if (input.failOnInsufficientBalance && input.amount < 0 && user.creditBalance + input.amount < 0) {
        return { status: 'insufficient-balance' };
      }

      const saved = await manager.getRepository(BillingTransaction).save({
        userId: input.userId,
        initiatorId: input.initiatorId,
        amount: input.amount,
        status: BillingTransactionStatus.Completed,
      });
      return { status: 'inserted', transaction: toTransactionRecord(saved as BillingTransaction) };
    });
  }

  /**
   * The original row is locked FOR NO KEY UPDATE, not FOR UPDATE: the refund insert takes a KEY SHARE lock on it through
   * the refundOfId foreign key, which FOR UPDATE would block. Concurrent refunds of one transaction queue on the lock,
   * and each one sums the refunds the earlier ones committed.
   */
  insertRefund(input: NewRefund): Promise<RefundOutcome> {
    return this.contexts.run(undefined, async (manager, scope) => {
      const original = await manager
        .createQueryBuilder(BillingTransaction, 'original')
        .where('original.id = :id', { id: input.originalId })
        .setLock('for_no_key_update')
        .getOne();
      if (!original) return { status: 'rejected', reason: 'not-found' };
      // Read from the locked row: a status change that commits while this refund waits counts.
      if (original.status !== BillingTransactionStatus.Completed)
        return { status: 'rejected', reason: 'not-completed' };

      const refunded = await this.sumRefunds(manager, original.id);
      const amount = signedRefundAmount(Number(original.amount), refunded, input.amount);
      if (amount === null) return { status: 'rejected', reason: 'exceeds-refundable' };

      const saved = await manager.getRepository(BillingTransaction).save({
        userId: original.userId,
        initiatorId: input.initiatorId,
        amount,
        status: BillingTransactionStatus.Completed,
        refundOfId: original.id,
      });
      const refund = toTransactionRecord(saved as BillingTransaction);
      await this.audit.record(input.audit(refund), scope);
      return { status: 'refunded', refund };
    });
  }

  sumRefundedAmount(transactionId: number): Promise<number> {
    return this.sumRefunds(this.transactions.manager, transactionId);
  }

  private async sumRefunds(manager: EntityManager, originalId: number): Promise<number> {
    const refunded = await manager
      .createQueryBuilder(BillingTransaction, 'refund')
      .select('COALESCE(SUM(ABS(refund.amount)), 0)', 'total')
      .where('refund.refundOfId = :id', { id: originalId })
      .getRawOne<{ total: string | number }>();
    return Number(refunded?.total ?? 0);
  }

  settleUsageCharge(
    input: SettleUsageChargeInput,
    context?: BillingTransactionContext,
  ): Promise<BillingTransactionRecord> {
    return this.contexts.run(context, async (manager, scope) => {
      let settled: BillingTransactionRecord;
      if (input.existing) {
        // Only a bill that is not completed yet may be settled: a concurrent settlement that committed first wins.
        const updated = await manager
          .createQueryBuilder()
          .update(BillingTransaction)
          .set({ amount: input.amount, status: BillingTransactionStatus.Completed })
          .where('"id" = :id AND "status" <> :completed', {
            id: input.existing.id,
            completed: BillingTransactionStatus.Completed,
          })
          .execute();
        if (!updated.affected)
          throw new BadRequestException('Billing transaction already exists for this resource usage');
        settled = { ...input.existing, amount: input.amount, status: BillingTransactionStatus.Completed };
      } else {
        // ON CONFLICT DO NOTHING: a failed INSERT would abort the PostgreSQL transaction. A concurrent settlement of
        // the same usage holds the unique index on resourceUsageId; this one waits for it and then inserts nothing.
        const inserted = await manager
          .createQueryBuilder()
          .insert()
          .into(BillingTransaction)
          .values({
            userId: input.userId,
            resourceUsageId: input.usageId,
            amount: input.amount,
            status: BillingTransactionStatus.Completed,
          } as Partial<BillingTransaction>)
          .orIgnore()
          .returning('*')
          .execute();
        const saved = (inserted.raw as BillingTransaction[])[0];
        if (!saved) throw new BadRequestException('Billing transaction already exists for this resource usage');
        settled = toTransactionRecord(saved);
      }
      await this.audit.record(input.audit(settled.id), scope);
      for (const item of input.items) {
        await manager.save(BillingTransactionItem, { billingTransactionId: settled.id, ...item });
      }
      return settled;
    });
  }

  async discardPendingUsageBill(usageId: number, context: BillingTransactionContext): Promise<boolean> {
    const manager = this.contexts.manager(context);
    await this.lockBillOfUsage(manager, usageId);
    // The items go with the bill (ON DELETE CASCADE). A bill another transaction refers to is never deleted: those
    // references cascade too, and would take a refund or correction with them.
    const deleted = await manager
      .createQueryBuilder()
      .delete()
      .from(BillingTransaction)
      .where('"resourceUsageId" = :usageId AND "status" <> :completed', {
        usageId,
        completed: BillingTransactionStatus.Completed,
      })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM "resource_metering_session" "meter" WHERE "meter"."usageId" = :usageId
          AND "meter"."status" = :pendingMeter AND "meter"."creditsPerUnit" > 0)`,
        { pendingMeter: ResourceMeteringSessionStatus.Pending },
      )
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM "billing_transaction" "refund" WHERE "refund"."refundOfId" = "billing_transaction"."id")`,
      )
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM "billing_transaction" "correction"
          WHERE "correction"."correctionOfId" = "billing_transaction"."id")`,
      )
      .execute();
    return Boolean(deleted.affected);
  }

  async findTransactionByExternalReference(reference: string): Promise<BillingTransactionRecord | null> {
    const row = await this.transactions.findOneBy({ externalReference: reference });
    return row ? toTransactionRecord(row) : null;
  }

  async listPendingTransactionsByReferencePrefix(prefix: string): Promise<BillingTransactionRecord[]> {
    const rows = await this.transactions.findBy({
      status: BillingTransactionStatus.Pending,
      // Not LIKE: `_` in the prefix would match any character.
      externalReference: Raw((reference) => `starts_with(${reference}, :prefix)`, { prefix }),
    });
    return rows.map(toTransactionRecord);
  }

  async hasRunningUsageBill(userId: number): Promise<boolean> {
    return this.transactions.existsBy({
      userId,
      status: BillingTransactionStatus.Pending,
      // A pending top-up has no usage, so its end time is null as well.
      resourceUsageId: Not(IsNull()),
      resourceUsage: { endTime: IsNull() },
    });
  }

  async findTransactionRecord(transactionId: number): Promise<BillingTransactionRecord | null> {
    const row = await this.transactions.findOneBy({ id: transactionId });
    return row ? toTransactionRecord(row) : null;
  }

  async updateTransactionStatus(
    transactionId: number,
    from: BillingTransactionStatus,
    status: BillingTransactionStatus,
  ): Promise<BillingTransactionRecord | null> {
    const { affected } = await this.transactions.update({ id: transactionId, status: from }, { status });
    if (!affected) return null;
    return toTransactionRecord(await this.transactions.findOneByOrFail({ id: transactionId }));
  }

  async findUsageReceipt(transactionId: number): Promise<UsageReceiptSource | null> {
    const row = await this.transactions.findOne({
      where: { id: transactionId, status: BillingTransactionStatus.Completed },
      relations: { items: true, user: true, resourceUsage: { resource: true, user: true, project: true } },
    });
    return row ? toUsageReceipt(row) : null;
  }
}
