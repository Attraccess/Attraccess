import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Flow } from '@attraccess/database-entities';
import type {
  FlowCanvasInput,
  FlowEditLease,
  FlowEditLeaseHolder,
  FlowTestState,
} from '@attraccess/application-models';
import type { TransactionContext } from '../../transaction-context';
import { ScopedUnitOfWork, UNIT_OF_WORK } from '../../unit-of-work';
import type { ArmedFlowTest, FlowEditLeaseStore } from '../../../resources/flows/edit-session/flow-edit-lease.port';
import { managerFor } from '../resources/persistence-context';

type LeaseRow = Pick<Flow, 'id' | 'editLeaseUntil' | 'editLease'>;

const isActive = (row: LeaseRow | null, now: Date): row is LeaseRow & { editLease: FlowEditLease } =>
  !!row?.editLease && !!row.editLeaseUntil && row.editLeaseUntil.getTime() > now.getTime();

/** Edit leases on the `flow` row; every change locks the row, so two instances never both take a lease or a test. */
@Injectable()
export class TypeOrmFlowEditLeaseStore implements FlowEditLeaseStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() @Inject(UNIT_OF_WORK) private readonly unitOfWork?: ScopedUnitOfWork<EntityManager>,
  ) {}

  async read(flowId: number, now: Date): Promise<FlowEditLease | null> {
    const row = await this.dataSource.getRepository(Flow).findOne({
      select: { id: true, editLeaseUntil: true, editLease: true },
      where: { id: flowId },
    });
    return isActive(row, now) ? row.editLease : null;
  }

  /** Runs `change` on the locked row; what it returns is written back unless it is undefined. */
  private async change<T>(
    flowId: number,
    change: (row: LeaseRow | null) => { write?: Partial<Flow>; result: T },
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      const row = await manager
        .getRepository(Flow)
        .createQueryBuilder('flow')
        .select(['flow.id', 'flow.editLeaseUntil', 'flow.editLease'])
        .where('flow.id = :flowId', { flowId })
        .setLock('pessimistic_write')
        .getOne();
      const { write, result } = change(row);
      if (row && write) await manager.getRepository(Flow).update({ id: flowId }, write);
      return result;
    });
  }

  acquire(flowId: number, holder: FlowEditLeaseHolder, now: Date, until: Date): Promise<FlowEditLease | null> {
    return this.change(flowId, (row) => {
      if (!row) return { result: null };
      if (isActive(row, now) && row.editLease.holder.userId !== holder.userId) return { result: row.editLease };
      const own = isActive(row, now) ? row.editLease : null;
      const lease: FlowEditLease = {
        holder,
        startedAt: own?.startedAt ?? now.toISOString(),
        expiresAt: until.toISOString(),
        test: own?.test ?? null,
      };
      return {
        write: { editLeaseUntil: until, editLease: lease, ...(own ? {} : { editTestDraft: null }) },
        result: lease,
      };
    });
  }

  release(flowId: number, userId: number, now: Date): Promise<void> {
    return this.change(flowId, (row) => {
      if (!row || (isActive(row, now) && row.editLease.holder.userId !== userId)) return { result: undefined };
      return { write: { editLeaseUntil: null, editLease: null, editTestDraft: null }, result: undefined };
    });
  }

  setTest(
    flowId: number,
    userId: number,
    now: Date,
    test: FlowTestState | null,
    draft: FlowCanvasInput | null,
  ): Promise<boolean> {
    return this.change(flowId, (row) => {
      if (!isActive(row, now) || row.editLease.holder.userId !== userId) return { result: false };
      return { write: { editLease: { ...row.editLease, test }, editTestDraft: draft }, result: true };
    });
  }

  claimTest(flowId: number, testId: string, now: Date): Promise<boolean> {
    return this.change(flowId, (row) => {
      const test = isActive(row, now) ? row.editLease.test : null;
      if (!row?.editLease || !test || test.id !== testId || test.claimedAt) return { result: false };
      if (new Date(test.expiresAt).getTime() <= now.getTime()) return { result: false };
      return {
        write: { editLease: { ...row.editLease, test: { ...test, claimedAt: now.toISOString() } } },
        result: true,
      };
    });
  }

  finishTest(flowId: number, testId: string, failed: boolean, now: Date): Promise<void> {
    return this.change(flowId, (row) => {
      const test = row?.editLease?.test;
      if (!row?.editLease || !test || test.id !== testId) return { result: undefined };
      return {
        write: { editLease: { ...row.editLease, test: { ...test, finishedAt: now.toISOString(), failed } } },
        result: undefined,
      };
    });
  }

  async armedTests(now: Date, context?: TransactionContext): Promise<ArmedFlowTest[]> {
    const rows = await managerFor(context, this.dataSource.manager, this.unitOfWork)
      .getRepository(Flow)
      .createQueryBuilder('flow')
      .select(['flow.id', 'flow.scope', 'flow.resourceId', 'flow.editLeaseUntil', 'flow.editLease'])
      .addSelect('flow.editTestDraft')
      .where('"flow"."editLeaseUntil" > :now', { now })
      .andWhere(`jsonb_typeof("flow"."editLease" -> 'test') = 'object'`)
      .getMany();
    return rows.flatMap((row) => {
      const test = row.editLease?.test;
      if (!test || test.claimedAt || !row.editTestDraft) return [];
      if (new Date(test.expiresAt).getTime() <= now.getTime()) return [];
      return [{ flowId: row.id, scope: row.scope, resourceId: row.resourceId, test, draft: row.editTestDraft }];
    });
  }
}
