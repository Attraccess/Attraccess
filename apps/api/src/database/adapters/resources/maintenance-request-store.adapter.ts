import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { formatUserDisplayName } from '@attraccess/shared';
import { Resource, ResourceMaintenance, ResourceMaintenanceRequest, User } from '@attraccess/database-entities';
import { MaintenanceRequestStatus, type ResourceMaintenanceRequestRecord } from '@attraccess/application-models';
import type { ResourcePersistenceContext } from '../../../resources/resource-persistence-context';
import type {
  MaintenanceNotificationStore,
  MaintenanceRequestResolution,
  MaintenanceRequestStore,
  OpenMaintenanceRequests,
  RequestForNotification,
} from '../../../resources/maintenances/maintenance-request-store.port';
import { toMaintenanceRequestRecord } from './maintenance-mappers';
import { TypeOrmResourceRecipientStore } from './resource-recipient-store.adapter';
import { findRelations } from '../find-options';
import { ScopedUnitOfWork, UNIT_OF_WORK } from '../../unit-of-work';
import { managerFor } from './persistence-context';

const REQUEST_RELATIONS = ['createdByUser', 'resolvedByUser', 'resultingMaintenance'];

@Injectable()
export class TypeOrmMaintenanceRequestStore implements MaintenanceRequestStore {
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

  async create(
    resourceId: number,
    createdByUserId: number | null,
    reason: string,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRequestRecord> {
    const manager = this.manager(context);
    const repository = manager.getRepository(ResourceMaintenanceRequest);
    const saved = await repository.save(
      repository.create({
        resource: { id: resourceId } as Resource,
        reason,
        status: MaintenanceRequestStatus.OPEN,
        createdByUser: createdByUserId === null ? null : ({ id: createdByUserId } as User),
      }),
    );
    return this.reload(saved.id, manager);
  }

  async page(
    resourceId: number,
    status: MaintenanceRequestStatus,
    skip: number,
    take: number,
  ): Promise<{ data: ResourceMaintenanceRequestRecord[]; total: number }> {
    const [rows, total] = await this.dataSource.getRepository(ResourceMaintenanceRequest).findAndCount({
      where: { resourceId, status },
      relations: findRelations(REQUEST_RELATIONS),
      order: { createdAt: 'DESC' },
      skip,
      take,
    });
    return { data: rows.map(toMaintenanceRequestRecord), total };
  }

  async openOf(resourceIds: number[]): Promise<Map<number, OpenMaintenanceRequests>> {
    if (resourceIds.length === 0) return new Map();
    const rows = await this.dataSource
      .getRepository(ResourceMaintenanceRequest)
      .createQueryBuilder('request')
      .select('request.resourceId', 'resourceId')
      .addSelect('COUNT(*)', 'count')
      .addSelect('MAX(request.createdAt)', 'newestAt')
      .where('request.resourceId IN (:...resourceIds)', { resourceIds })
      .andWhere('request.status = :status', { status: MaintenanceRequestStatus.OPEN })
      .groupBy('request.resourceId')
      .getRawMany<{ resourceId: number; count: string; newestAt: Date | string }>();
    return new Map(
      rows.map((row) => [Number(row.resourceId), { count: Number(row.count), newestAt: new Date(row.newestAt) }]),
    );
  }

  async findById(
    requestId: number,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRequestRecord | null> {
    const entity = await this.manager(context)
      .getRepository(ResourceMaintenanceRequest)
      .findOne({ where: { id: requestId }, relations: findRelations(REQUEST_RELATIONS) });
    return entity ? toMaintenanceRequestRecord(entity) : null;
  }

  async resolve(
    requestId: number,
    resolution: MaintenanceRequestResolution,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRequestRecord | null> {
    const manager = this.manager(context);
    // One conditional UPDATE: of two concurrent resolutions only the first matches the open row.
    const result = await manager
      .getRepository(ResourceMaintenanceRequest)
      .createQueryBuilder()
      .update(ResourceMaintenanceRequest)
      .set({
        status: resolution.status,
        resolvedAt: resolution.resolvedAt,
        resolvedByUser: { id: resolution.resolvedByUserId } as User,
        ...(resolution.resultingMaintenanceId === undefined
          ? {}
          : { resultingMaintenance: { id: resolution.resultingMaintenanceId } as ResourceMaintenance }),
      })
      .where('id = :requestId', { requestId })
      .andWhere('status = :open', { open: MaintenanceRequestStatus.OPEN })
      .execute();
    if (!result.affected) return null;
    return this.reload(requestId, manager);
  }

  private async reload(
    requestId: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ResourceMaintenanceRequestRecord> {
    const entity = await manager
      .getRepository(ResourceMaintenanceRequest)
      .findOneOrFail({ where: { id: requestId }, relations: findRelations(REQUEST_RELATIONS) });
    return toMaintenanceRequestRecord(entity);
  }
}

@Injectable()
export class TypeOrmMaintenanceNotificationStore implements MaintenanceNotificationStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly recipients: TypeOrmResourceRecipientStore,
  ) {}

  async findRequest(requestId: number): Promise<RequestForNotification | null> {
    const request = await this.dataSource
      .getRepository(ResourceMaintenanceRequest)
      .findOne({ where: { id: requestId }, relations: { createdByUser: true } });
    if (!request) return null;
    return {
      id: request.id,
      reason: request.reason,
      createdByUsername: request.createdByUser?.username ?? null,
      createdByDisplayName: request.createdByUser ? formatUserDisplayName(request.createdByUser) : null,
    };
  }

  async findResource(resourceId: number) {
    const resource = await this.recipients.findResource(resourceId);
    return resource && { id: resource.id, name: resource.name, groupIds: resource.groupIds };
  }

  findUsersByIds(userIds: number[]) {
    return this.recipients.findUsersByIds(userIds);
  }

  findIntroducerUsers(resourceId: number, groupIds: number[]) {
    return this.recipients.findIntroducerUsers(resourceId, groupIds);
  }
}
