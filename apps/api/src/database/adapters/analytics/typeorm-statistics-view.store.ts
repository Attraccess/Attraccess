import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DashboardPin, StatisticsSavedView, User } from '@attraccess/database-entities';
import { DataSource, EntityManager } from 'typeorm';
import {
  statisticsViewNameKey,
  type NewStatisticsView,
  type StatisticsView,
  type StatisticsViewStore,
} from '../../../analytics/statistics-views/statistics-view-store.port';
import { UNIT_OF_WORK, type TransactionScope, type UnitOfWork } from '../../unit-of-work';
import { managerFor } from '../transaction-scope';

/** Ids outside PostgreSQL's integer cannot be stored, and must not fail the query. */
const MAX_ID = 2_147_483_647;

const toView = (row: StatisticsSavedView): StatisticsView => ({
  id: row.id,
  name: row.name,
  isStartView: row.isStartView,
  filters: {
    period: row.period as StatisticsView['filters']['period'],
    start: row.startDate,
    end: row.endDate,
    userIds: row.userIds,
    resourceIds: row.resourceIds,
    groupId: row.groupId,
    maxSessionHours: row.maxSessionHours,
  },
});

const toRow = (userId: number, { name, isStartView, filters }: NewStatisticsView) => ({
  userId,
  name,
  nameKey: statisticsViewNameKey(name),
  isStartView,
  period: filters.period,
  startDate: filters.start,
  endDate: filters.end,
  userIds: filters.userIds,
  resourceIds: filters.resourceIds,
  groupId: filters.groupId,
  maxSessionHours: filters.maxSessionHours,
});

@Injectable()
export class TypeOrmStatisticsViewStore implements StatisticsViewStore {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  list(userId: number, scope?: TransactionScope): Promise<StatisticsView[]> {
    return this.read(managerFor(this.source, this.uow, scope), userId);
  }

  async listForUpdate(userId: number, scope: TransactionScope): Promise<StatisticsView[]> {
    const manager = managerFor(this.source, this.uow, scope);
    // Writes of one user wait for each other (see the dashboard pin store for the lock mode).
    await manager
      .createQueryBuilder(User, 'user')
      .select('user.id')
      .where('user.id = :userId', { userId })
      .setLock('for_no_key_update')
      .getOneOrFail();
    return this.read(manager, userId);
  }

  async create(userId: number, view: NewStatisticsView, scope: TransactionScope): Promise<StatisticsView> {
    const repository = managerFor(this.source, this.uow, scope).getRepository(StatisticsSavedView);
    return toView(await repository.save(repository.create(toRow(userId, view))));
  }

  async update(userId: number, view: StatisticsView, scope: TransactionScope): Promise<boolean> {
    const result = await managerFor(this.source, this.uow, scope)
      .getRepository(StatisticsSavedView)
      .update({ id: view.id, userId }, toRow(userId, view));
    return !!result.affected;
  }

  async clearStartView(userId: number, scope: TransactionScope): Promise<void> {
    await managerFor(this.source, this.uow, scope)
      .getRepository(StatisticsSavedView)
      .update({ userId, isStartView: true }, { isStartView: false });
  }

  async delete(userId: number, id: number, scope: TransactionScope): Promise<boolean> {
    if (id < 1 || id > MAX_ID) return false;
    const manager = managerFor(this.source, this.uow, scope);
    const result = await manager.getRepository(StatisticsSavedView).delete({ id, userId });
    if (!result.affected) return false;
    await manager.getRepository(DashboardPin).delete({ userId, itemType: 'statistics-view', itemId: String(id) });
    return true;
  }

  private async read(manager: EntityManager, userId: number): Promise<StatisticsView[]> {
    const rows = await manager
      .getRepository(StatisticsSavedView)
      .find({ where: { userId }, order: { nameKey: 'ASC' } });
    return rows.map(toView);
  }
}
