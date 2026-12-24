import { Injectable, NotFoundException, Inject } from '@nestjs/common';
import {
  MaintenanceRequestStatus,
  type ResourceMaintenanceRecord,
  type ResourceMaintenanceRequestRecord,
} from '@attraccess/application-models';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ResourceMaintenanceService } from './maintenance.service';
import { ResourceMaintenanceRequestCreatedEvent } from './events/maintenance-request-created.event';
import { ListMaintenanceRequestsDto } from './dtos/list-maintenance-requests.dto';
import { ResolveMaintenanceRequestAction } from './dtos/resolve-maintenance-request.dto';
import {
  MAINTENANCE_REQUEST_STORE,
  type MaintenanceRequestStore,
  type OpenMaintenanceRequests,
} from './maintenance-request-store.port';
import { expectedEnd } from './expected-end';
import { MaintenanceRequestAlreadyResolvedError } from './errors/maintenance-request-already-resolved.error';
import { ResourceMaintenanceRequestResolvedEvent } from './events/maintenance-request-resolved.event';
import { UNIT_OF_WORK, type UnitOfWork } from '../../database/unit-of-work';
import { ResourceDataChangedEvent } from '../events/resource-data-changed.event';
import type { ResourcePersistenceContext } from '../resource-persistence-context';

export interface ConvertMaintenanceRequestOptions {
  /** Replaces the text of the request as the reason of the maintenance. */
  reason?: string | null;
  /** How long the maintenance is expected to take, from now. */
  expectedDurationMinutes?: number | null;
  /** Refuse with MaintenanceAlreadyActiveError while the resource is in maintenance (readers; the web allows it). */
  onlyWithoutActiveMaintenance?: boolean;
}

/** Throws inside the transaction, so a conversion that lost against another resolution is rolled back. */
function requireResolved(request: ResourceMaintenanceRequestRecord | null): ResourceMaintenanceRequestRecord {
  if (!request) throw new MaintenanceRequestAlreadyResolvedError();
  return request;
}

@Injectable()
export class MaintenanceRequestService {
  constructor(
    @Inject(MAINTENANCE_REQUEST_STORE)
    private readonly store: MaintenanceRequestStore,
    @Inject(EventEmitter2)
    private readonly eventEmitter: EventEmitter2,
    private readonly maintenanceService: ResourceMaintenanceService,
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: UnitOfWork,
  ) {}

  /**
   * Create a maintenance request for a resource (any authenticated user reporting a broken machine; no user when the
   * system files it). With a context it joins that transaction, and it is announced after the commit.
   */
  async createRequest(
    resourceId: number,
    userId: number | null,
    reason: string,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRequestRecord> {
    if (!(await this.store.resourceExists(resourceId, context))) {
      throw new NotFoundException(`Resource with ID ${resourceId} not found`);
    }

    const saved = await this.store.create(resourceId, userId, reason, context);
    const announce = () => {
      this.eventEmitter.emit(
        ResourceMaintenanceRequestCreatedEvent.EVENT_NAME,
        new ResourceMaintenanceRequestCreatedEvent(resourceId, saved.id),
      );
    };
    if (context) context.afterCommit(announce);
    else announce();
    return saved;
  }

  /**
   * List maintenance requests of a resource with pagination. Defaults to open requests only.
   */
  async listRequests(
    resourceId: number,
    options: ListMaintenanceRequestsDto = {},
  ): Promise<{ data: ResourceMaintenanceRequestRecord[]; total: number; page: number; limit: number }> {
    const { page = 1, limit = 10, status = MaintenanceRequestStatus.OPEN } = options;
    const skip = (page - 1) * limit;

    if (!(await this.store.resourceExists(resourceId))) {
      throw new NotFoundException(`Resource with ID ${resourceId} not found`);
    }

    const { data, total } = await this.store.page(resourceId, status, skip, limit);

    return { data, total, page, limit };
  }

  /** The resources of the list with open requests: how many, and when the newest was filed. */
  async getOpenRequests(resourceIds: number[]): Promise<Map<number, OpenMaintenanceRequests>> {
    return this.store.openOf(resourceIds);
  }

  /**
   * Get a single request by ID with audit relations.
   */
  async getRequestById(requestId: number): Promise<ResourceMaintenanceRequestRecord> {
    const request = await this.store.findById(requestId);
    if (!request) {
      throw new NotFoundException(`Maintenance request with ID ${requestId} not found`);
    }
    return request;
  }

  /**
   * Resolve an open request. 'convert' starts an instant maintenance from it; 'dismiss' closes it.
   * Only maintenance users reach this (guarded at the controller and in the reader handler).
   * Converting is one transaction: a request somebody else resolved meanwhile leaves no maintenance behind.
   */
  async resolveRequest(
    resourceId: number,
    requestId: number,
    userId: number,
    action: ResolveMaintenanceRequestAction,
    options: ConvertMaintenanceRequestOptions = {},
  ): Promise<ResourceMaintenanceRequestRecord> {
    const request = await this.getRequestById(requestId);

    if (request.resourceId !== resourceId) {
      throw new NotFoundException('Maintenance request not found');
    }

    if (request.status !== MaintenanceRequestStatus.OPEN) {
      throw new MaintenanceRequestAlreadyResolvedError();
    }

    const resolved =
      action === ResolveMaintenanceRequestAction.CONVERT
        ? await this.unitOfWork.run(async (scope) => {
            const maintenance = await this.startMaintenanceFor(request, userId, options, scope);
            const resolution = {
              status: MaintenanceRequestStatus.RESOLVED,
              resolvedByUserId: userId,
              resolvedAt: new Date(),
              resultingMaintenanceId: maintenance.id,
            };
            return requireResolved(await this.store.resolve(requestId, resolution, scope));
          })
        : requireResolved(
            await this.store.resolve(requestId, {
              status: MaintenanceRequestStatus.DISMISSED,
              resolvedByUserId: userId,
              resolvedAt: new Date(),
            }),
          );
    this.eventEmitter.emit(
      ResourceMaintenanceRequestResolvedEvent.EVENT_NAME,
      new ResourceMaintenanceRequestResolvedEvent(resourceId, requestId),
    );
    this.eventEmitter.emit(ResourceDataChangedEvent.EVENT_NAME, new ResourceDataChangedEvent(resourceId));
    return resolved;
  }

  private startMaintenanceFor(
    request: ResourceMaintenanceRequestRecord,
    userId: number,
    { expectedDurationMinutes, onlyWithoutActiveMaintenance, ...options }: ConvertMaintenanceRequestOptions,
    scope: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRecord> {
    // Also for the null an API client may send.
    const reason = options.reason ?? request.reason;
    if (onlyWithoutActiveMaintenance) {
      return this.maintenanceService.startMaintenanceNow(
        request.resourceId,
        { reason, expectedDurationMinutes },
        userId,
        scope,
      );
    }
    const startTime = new Date();
    return this.maintenanceService.createMaintenance(
      request.resourceId,
      {
        startTime: startTime.toISOString(),
        endTime: expectedEnd(startTime, expectedDurationMinutes),
        reason,
      },
      userId,
      scope,
    );
  }
}
