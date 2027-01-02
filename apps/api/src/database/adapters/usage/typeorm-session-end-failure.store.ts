import { ResourceUsage } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { SessionEndFailureStore } from '../../../resources/usage/sessions/session-end-failure-store.port';
import type { TransactionContext } from '../../transaction-context';
import { EntityManagerResolver } from '../entity-manager-resolver';

/** The failed tries to end a session; the column is left out of every other read. */
export async function failedEndsOf(manager: EntityManager, usageId: number): Promise<number> {
  const row = await manager.findOne(ResourceUsage, {
    where: { id: usageId },
    select: { id: true, failedEndCount: true },
  });
  return row?.failedEndCount ?? 0;
}

/** TypeORM implementation of the session end failure port. */
@Injectable()
export class TypeOrmSessionEndFailureStore implements SessionEndFailureStore {
  constructor(private readonly managers: EntityManagerResolver) {}

  countFailedEnds(usageId: number, context?: TransactionContext): Promise<number> {
    return failedEndsOf(this.managers.resolve(context), usageId);
  }

  async recordFailedEnd(usageId: number, context?: TransactionContext): Promise<void> {
    await this.managers
      .resolve(context)
      .createQueryBuilder()
      .update(ResourceUsage)
      .set({ failedEndCount: () => `"failedEndCount" + 1` })
      .where(`id = :usageId AND "endTime" IS NULL`, { usageId })
      .execute();
  }
}
