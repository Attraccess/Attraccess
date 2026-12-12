import { Injectable, Optional, Inject } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { Resource, ResourceIntroducer, ResourceMaintenance, User } from '@attraccess/database-entities';
import type { MaintenanceSortField, ResourceMaintenanceRecord } from '@attraccess/application-models';
import type { ResourcePersistenceContext } from '../../../resources/resource-persistence-context';
import type {
  CreateManualMaintenanceInput,
  CreateScheduledMaintenanceInput,
  MaintenanceAccessLookup,
  MaintenancePageFilter,
  ResourceMaintenanceStore,
} from '../../../resources/maintenances/maintenance-store.port';
import { ScopedUnitOfWork, UNIT_OF_WORK } from '../../unit-of-work';
import { managerFor } from './persistence-context';
import { toMaintenanceRecord } from './maintenance-mappers';
import { findRelations } from '../find-options';
import { applyListSort, type ListSortColumns } from '../list-sort';
import { RESOURCE_LOCK, lockResource } from './resource-locks';

const AUDIT_USERS = ['createdByUser', 'completedByUser'];

/** The SQL of each sortable maintenance field. */
const MAINTENANCE_SORT_COLUMNS: ListSortColumns<MaintenanceSortField> = {
  startTime: 'maintenance.startTime',
  endTime: { expression: 'maintenance.endTime', nullable: true },
  completedAt: { expression: 'maintenance.completedAt', nullable: true },
};

/** Not finished yet. endTime is only an estimate; only finishing (completedAt) ends a maintenance. */
const UNFINISHED = 'maintenance.completedAt IS NULL';

@Injectable()
export class TypeOrmResourceMaintenanceStore implements ResourceMaintenanceStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() @Inject(UNIT_OF_WORK) private readonly unitOfWork?: ScopedUnitOfWork<EntityManager>,
  ) {}

  private manager(context?: ResourcePersistenceContext): EntityManager {
    return managerFor(context, this.dataSource.manager, this.unitOfWork);
  }

  async resourceExists(resourceId: number, context?: ResourcePersistenceContext): Promise<boolean> {
    return (
      (await this.manager(context)
        .getRepository(Resource)
        .findOne({ where: { id: resourceId } })) !== null
    );
  }

  async page(
    resourceId: number,
    filter: MaintenancePageFilter,
  ): Promise<{ data: ResourceMaintenanceRecord[]; total: number }> {
    const { includeUpcoming, includeActive, includePast, now, skip, take, sort = {} } = filter;
    const queryBuilder = this.dataSource
      .getRepository(ResourceMaintenance)
      .createQueryBuilder('maintenance')
      .where('maintenance.resourceId = :resourceId', { resourceId });

    if (!(includeUpcoming && includeActive && includePast)) {
      // endTime is only an estimate: a maintenance is past once it is finished (completedAt), never by time.
      const conditions: string[] = [];
      if (includeUpcoming) conditions.push(`(maintenance.startTime > :now AND ${UNFINISHED})`);
      if (includeActive) conditions.push(`(maintenance.startTime <= :now AND ${UNFINISHED})`);
      if (includePast) conditions.push('maintenance.completedAt IS NOT NULL');
      if (conditions.length > 0) queryBuilder.andWhere(`(${conditions.join(' OR ')})`, { now });
    }

    if (!applyListSort(queryBuilder, sort, MAINTENANCE_SORT_COLUMNS, 'maintenance.id')) {
      queryBuilder.orderBy('maintenance.startTime', 'ASC');
    }
    const total = await queryBuilder.getCount();
    queryBuilder
      .leftJoinAndSelect('maintenance.createdByUser', 'createdByUser')
      .leftJoinAndSelect('maintenance.completedByUser', 'completedByUser');
    const rows = await queryBuilder.skip(skip).take(take).getMany();
    return { data: rows.map(toMaintenanceRecord), total };
  }

  async findById(maintenanceId: number): Promise<ResourceMaintenanceRecord | null> {
    const entity = await this.dataSource
      .getRepository(ResourceMaintenance)
      .findOne({ where: { id: maintenanceId }, relations: findRelations(AUDIT_USERS) });
    return entity ? toMaintenanceRecord(entity) : null;
  }

  async findOverlapping(resourceId: number, from: Date, to: Date, now: Date): Promise<ResourceMaintenanceRecord[]> {
    const rows = await this.dataSource
      .getRepository(ResourceMaintenance)
      .createQueryBuilder('maintenance')
      .where('maintenance.resourceId = :resourceId', { resourceId })
      .andWhere('maintenance.startTime < :to', { to })
      // Window end: completedAt once finished; else the estimate while it is still ahead; else open-ended.
      .andWhere(
        `(CASE
            WHEN maintenance.completedAt IS NOT NULL THEN maintenance.completedAt > :from
            WHEN maintenance.endTime IS NOT NULL AND maintenance.endTime > :now THEN maintenance.endTime > :from
            ELSE TRUE
          END)`,
        { from, now },
      )
      .orderBy('maintenance.startTime', 'ASC')
      .addOrderBy('maintenance.id', 'ASC')
      .getMany();
    return rows.map(toMaintenanceRecord);
  }

  async hasActive(
    filter: { resourceId: number; scheduleId?: number },
    now: Date,
    context?: ResourcePersistenceContext,
  ): Promise<boolean> {
    const manager = this.manager(context);
    // Inside a unit of work the answer decides whether a maintenance is created next: the per-resource lock (held
    // until commit) makes that check-then-create exclusive, so two schedules, a cron run and an event-driven
    // evaluation cannot all create one.
    // The caller read `now` before waiting for the lock. A holder that created a maintenance while we waited stamped
    // it later than that, so compare against the time the lock was granted, or its maintenance is missed.
    let startedBy = now;
    if (context) {
      await lockResource(manager, RESOURCE_LOCK.maintenance, filter.resourceId);
      startedBy = new Date(Math.max(now.getTime(), Date.now()));
    }
    const query = manager
      .getRepository(ResourceMaintenance)
      .createQueryBuilder('maintenance')
      .where('maintenance.resourceId = :resourceId', { resourceId: filter.resourceId })
      .andWhere('maintenance.startTime <= :startedBy', { startedBy })
      .andWhere(UNFINISHED);
    if (filter.scheduleId) {
      query.andWhere('maintenance.maintenanceScheduleId = :scheduleId', { scheduleId: filter.scheduleId });
    }
    return !!(await query.getOne());
  }

  async activeResourceIds(resourceIds: number[], now: Date): Promise<Set<number>> {
    const active = await this.dataSource
      .getRepository(ResourceMaintenance)
      .createQueryBuilder('maintenance')
      .select('DISTINCT maintenance.resourceId', 'resourceId')
      .where('maintenance.resourceId IN (:...resourceIds)', { resourceIds })
      .andWhere('maintenance.startTime <= :now', { now })
      .andWhere(UNFINISHED)
      .getRawMany<{ resourceId: number }>();
    return new Set(active.map((row) => Number(row.resourceId)));
  }

  async activeOf(resourceIds: number[], now: Date): Promise<ResourceMaintenanceRecord[]> {
    if (resourceIds.length === 0) return [];
    const rows = await this.dataSource
      .getRepository(ResourceMaintenance)
      .createQueryBuilder('maintenance')
      .leftJoinAndSelect('maintenance.createdByUser', 'createdByUser')
      .where('maintenance.resourceId IN (:...resourceIds)', { resourceIds })
      .andWhere('maintenance.startTime <= :now', { now })
      .andWhere(UNFINISHED)
      .orderBy('maintenance.startTime', 'ASC')
      .addOrderBy('maintenance.id', 'ASC')
      .getMany();
    return rows.map(toMaintenanceRecord);
  }

  async resourceIdsStartedBetween(after: Date, until: Date): Promise<number[]> {
    const rows = await this.dataSource
      .getRepository(ResourceMaintenance)
      .createQueryBuilder('maintenance')
      .select('DISTINCT maintenance.resourceId', 'resourceId')
      .where('maintenance.startTime > :after', { after })
      .andWhere('maintenance.startTime <= :until', { until })
      .andWhere(UNFINISHED)
      .orderBy('"resourceId"', 'ASC')
      .getRawMany<{ resourceId: number }>();
    return rows.map((row) => Number(row.resourceId));
  }

  async introducerManagedResourceIds(
    userId: number,
    resourceIds: number[],
    context?: ResourcePersistenceContext,
  ): Promise<Set<number>> {
    const matches = await this.manager(context)
      .getRepository(ResourceIntroducer)
      .createQueryBuilder('introducer')
      .leftJoin('introducer.resource', 'resource')
      .leftJoin('introducer.resourceGroup', 'resourceGroup')
      .leftJoin('resourceGroup.resources', 'groupResource')
      .select('resource.id', 'resourceId')
      .addSelect('groupResource.id', 'groupResourceId')
      .where('introducer.userId = :userId', { userId })
      .andWhere('(resource.id IN (:...resourceIds) OR groupResource.id IN (:...resourceIds))', { resourceIds })
      .getRawMany<{ resourceId: number | null; groupResourceId: number | null }>();

    return new Set(
      matches.flatMap((match) =>
        [match.resourceId, match.groupResourceId].filter((id): id is number => id != null).map(Number),
      ),
    );
  }

  async lookupMaintenanceAccess(
    userId: number,
    resourceId: number,
    context?: ResourcePersistenceContext,
  ): Promise<MaintenanceAccessLookup> {
    const manager = this.manager(context);
    const introducers = manager.getRepository(ResourceIntroducer);

    const direct = await introducers.findOne({ where: { user: { id: userId }, resource: { id: resourceId } } });
    if (direct) return 'direct';

    const resource = await manager
      .getRepository(Resource)
      .findOne({ where: { id: resourceId }, relations: { groups: true } });
    if (!resource) return 'resource-missing';

    const group = await introducers.findOne({
      where: { user: { id: userId }, resourceGroup: { id: In(resource.groups.map((candidate) => candidate.id)) } },
    });
    return group ? 'group' : 'none';
  }

  async createManual(
    input: CreateManualMaintenanceInput,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRecord> {
    const manager = this.manager(context);
    const repository = manager.getRepository(ResourceMaintenance);
    const saved = await repository.save(
      repository.create({
        resource: { id: input.resourceId } as Resource,
        startTime: input.startTime,
        endTime: input.endTime,
        reason: input.reason,
        createdByUser: input.createdByUserId != null ? ({ id: input.createdByUserId } as User) : undefined,
      }),
    );
    return this.reload(saved.id, manager);
  }

  async createFromSchedule(
    input: CreateScheduledMaintenanceInput,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRecord | null> {
    const manager = this.manager(context);
    const resource = await manager.getRepository(Resource).findOne({ where: { id: input.resourceId } });
    if (!resource) return null;
    const repository = manager.getRepository(ResourceMaintenance);
    const saved = await repository.save(
      repository.create({
        resource,
        startTime: input.startTime,
        endTime: null,
        reason: input.reason,
        maintenanceSchedule: { id: input.scheduleId } as ResourceMaintenance['maintenanceSchedule'],
      }),
    );
    return toMaintenanceRecord(saved);
  }

  async markFinished(
    maintenanceId: number,
    completedAt: Date,
    completedByUserId?: number,
  ): Promise<ResourceMaintenanceRecord | null> {
    // One conditional UPDATE: of two concurrent finishes only the first matches the unfinished row.
    const result = await this.dataSource
      .getRepository(ResourceMaintenance)
      .createQueryBuilder()
      .update(ResourceMaintenance)
      .set({
        completedAt,
        endTime: completedAt,
        ...(completedByUserId != null ? { completedByUser: { id: completedByUserId } as User } : {}),
      })
      .where('id = :maintenanceId', { maintenanceId })
      .andWhere('"completedAt" IS NULL')
      .andWhere('"startTime" <= :completedAt', { completedAt })
      .execute();
    if (!result.affected) return null;
    return this.reload(maintenanceId);
  }

  private async reload(
    maintenanceId: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ResourceMaintenanceRecord> {
    const entity = await manager
      .getRepository(ResourceMaintenance)
      .findOneOrFail({ where: { id: maintenanceId }, relations: findRelations(AUDIT_USERS) });
    return toMaintenanceRecord(entity);
  }
}
