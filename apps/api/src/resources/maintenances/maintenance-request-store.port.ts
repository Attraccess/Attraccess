import type {
  MaintenanceRequestStatus,
  ResourceMaintenanceRequestRecord,
  ResourceNotificationRecipient,
} from '@attraccess/application-models';
import type { ResourcePersistenceContext } from '../resource-persistence-context';

export const MAINTENANCE_REQUEST_STORE = Symbol.for('attraccess.resources.maintenance-request-store');

export interface MaintenanceRequestResolution {
  status: MaintenanceRequestStatus;
  resolvedByUserId: number;
  resolvedAt: Date;
  /** Set when the request was converted into a maintenance. */
  resultingMaintenanceId?: number;
}

/** How many requests of a resource are open, and when the newest of them was filed. */
export interface OpenMaintenanceRequests {
  count: number;
  newestAt: Date;
}

/** Requests that users file to report a resource as needing maintenance. */
export interface MaintenanceRequestStore {
  resourceExists(resourceId: number, context?: ResourcePersistenceContext): Promise<boolean>;

  /** Without a user nobody is named as its creator. */
  create(
    resourceId: number,
    createdByUserId: number | null,
    reason: string,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRequestRecord>;

  /** Newest first, with the users and the resulting maintenance. */
  page(
    resourceId: number,
    status: MaintenanceRequestStatus,
    skip: number,
    take: number,
  ): Promise<{ data: ResourceMaintenanceRequestRecord[]; total: number }>;

  /** The resources of the list with open requests. */
  openOf(resourceIds: number[]): Promise<Map<number, OpenMaintenanceRequests>>;

  findById(requestId: number, context?: ResourcePersistenceContext): Promise<ResourceMaintenanceRequestRecord | null>;

  /** Resolves a still open request. Null when it is no longer open, e.g. after a concurrent resolution. */
  resolve(
    requestId: number,
    resolution: MaintenanceRequestResolution,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRequestRecord | null>;
}

export const MAINTENANCE_NOTIFICATION_STORE = Symbol.for('attraccess.resources.maintenance-notification-store');

export interface RequestForNotification {
  id: number;
  reason: string;
  createdByUsername: string | null;
  createdByDisplayName: string | null;
}

/** What the maintenance request notification needs to know about the request, the resource and the recipients. */
export interface MaintenanceNotificationStore {
  findRequest(requestId: number): Promise<RequestForNotification | null>;

  findResource(resourceId: number): Promise<{ id: number; name: string; groupIds: number[] } | null>;

  findUsersByIds(userIds: number[]): Promise<ResourceNotificationRecipient[]>;

  /** The users holding an introducer or maintainer grant on the resource or on one of the groups. */
  findIntroducerUsers(resourceId: number, groupIds: number[]): Promise<ResourceNotificationRecipient[]>;
}
