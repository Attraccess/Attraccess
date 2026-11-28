import {
  BillingTransactionStatus,
  ResourceMeteringSessionStatus,
  type BillingTransactionDetail,
  type BillingTransactionRecord,
  type UsageReceiptSource,
} from '@attraccess/application-models';
import { BillingTransaction, BillingTransactionItem, User } from '@attraccess/database-entities';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AUDIT_RECORDER, type AuditRecorder } from '../../../audit/recorder/audit-event';
import {
  BillingAuditFactory,
  BillingLedgerStore,
  BillingTransactionContext,
  NewBillingTransaction,
  NewRefund,
  RefundAuditFactory,
  RefundRejection,
  SettleUsageChargeInput,
} from '../../../billing/ports/billing-ledger.port';
import { TransactionContextResolver } from '../transaction-context';
import { toTransactionDetail, toTransactionRecord, toUsageReceipt } from './billing-mappers';
import { findRelations } from '../find-options';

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
  ): Promise<{ transactions: BillingTransactionDetail[]; total: number }> {
    const [rows, total] = await this.transactions.findAndCount({
      where: { userId },
      skip: (page - 1) * limit,
      take: limit,
      relations: findRelations(DETAIL_RELATIONS),
      order: { createdAt: 'DESC', id: 'DESC' },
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
   * The original row is locked FOR NO KEY UPDATE, not FOR UPDATE: the refund insert takes a KEY SHARE lock on it through
   * the refundOfId foreign key, which FOR UPDATE would block. Concurrent refunds of one transaction queue on the lock,
   * and each one sums the refunds the earlier ones committed.
   */
  insertRefund(
    input: NewRefund,
    audit: RefundAuditFactory,
  ): Promise<{ refund: BillingTransactionRecord } | { rejected: RefundRejection }> {
    return this.contexts.run(undefined, async (manager, scope) => {
      const original = await manager
        .createQueryBuilder(BillingTransaction, 'original')
        .where('original.id = :id', { id: input.originalId })
        .setLock('for_no_key_update')
        .getOne();
      if (!original) return { rejected: 'not-found' as const };

      const refunded = await manager
        .createQueryBuilder(BillingTransaction, 'refund')
        .select('COALESCE(SUM(ABS(refund.amount)), 0)', 'total')
        .where('refund.refundOfId = :id', { id: original.id })
        .getRawOne<{ total: string | number }>();
      const alreadyRefunded = Number(refunded?.total ?? 0);
      const originalAmount = Number(original.amount);
      if (alreadyRefunded + input.amount > Math.abs(originalAmount)) {
        return { rejected: 'exceeds-refundable' as const };
      }

      const saved = await manager.getRepository(BillingTransaction).save({
        userId: original.userId,
        initiatorId: input.initiatorId,
        amount: originalAmount > 0 ? -input.amount : input.amount,
        status: BillingTransactionStatus.Completed,
        refundOfId: original.id,
      });
      const refund = toTransactionRecord(saved as BillingTransaction);
      await this.audit.record(audit(refund), scope);
      return { refund };
    });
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

  async listPendingTransactions(): Promise<BillingTransactionRecord[]> {
    const rows = await this.transactions.findBy({ status: BillingTransactionStatus.Pending });
    return rows.map(toTransactionRecord);
  }

  async updateTransactionStatus(
    transactionId: number,
    status: BillingTransactionStatus,
  ): Promise<BillingTransactionRecord> {
    await this.transactions.update(transactionId, { status });
    return toTransactionRecord(await this.transactions.findOneByOrFail({ id: transactionId }));
  }

  async findUsageReceipt(transactionId: number): Promise<UsageReceiptSource | null> {
    const row = await this.transactions.findOne({
      where: { id: transactionId, status: BillingTransactionStatus.Completed },
      relations: { items: true, user: true, resourceUsage: { resource: true, user: true } },
    });
    return row ? toUsageReceipt(row) : null;
  }
}
