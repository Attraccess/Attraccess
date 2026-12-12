import type { ListSort, MaintenanceSortField, ResourceMaintenanceRecord } from '@attraccess/application-models';
import type { ResourcePersistenceContext } from '../resource-persistence-context';

export const RESOURCE_MAINTENANCE_STORE = Symbol.for('attraccess.resources.maintenance-store');

export interface MaintenancePageFilter {
  includeUpcoming: boolean;
  includeActive: boolean;
  includePast: boolean;
  now: Date;
  skip: number;
  take: number;
  /** Without a field, soonest start first. */
  sort?: ListSort<MaintenanceSortField>;
}

/** Why a user may manage a resource's maintenance, or that the resource is gone. */
export type MaintenanceAccessLookup = 'direct' | 'group' | 'none' | 'resource-missing';

export interface CreateManualMaintenanceInput {
  resourceId: number;
  startTime: Date;
  endTime: Date | null;
  reason: string | null;
  createdByUserId?: number;
}

export interface CreateScheduledMaintenanceInput {
  resourceId: number;
  scheduleId: number;
  reason: string;
  startTime: Date;
}

/** Maintenance records of resources and the introducer relations that decide who may manage them. */
export interface ResourceMaintenanceStore {
  resourceExists(resourceId: number, context?: ResourcePersistenceContext): Promise<boolean>;

  /** Maintenances of a resource, soonest start first unless sorted, with the users that created and completed them. */
  page(
    resourceId: number,
    filter: MaintenancePageFilter,
  ): Promise<{ data: ResourceMaintenanceRecord[]; total: number }>;

  findById(maintenanceId: number): Promise<ResourceMaintenanceRecord | null>;

  /**
   * Maintenances whose window overlaps [from, to), soonest first. The window is [startTime, completedAt) once
   * finished; [startTime, endTime) while unfinished and the estimated end is still after `now`; otherwise
   * [startTime, infinity), as an unfinished maintenance whose estimate has passed is still active.
   */
  findOverlapping(resourceId: number, from: Date, to: Date, now: Date): Promise<ResourceMaintenanceRecord[]>;

  /**
   * True when a maintenance of the resource (optionally of one schedule) is active: started and not finished.
   * endTime is only an estimate and plays no part.
   */
  hasActive(
    filter: { resourceId: number; scheduleId?: number },
    now: Date,
    context?: ResourcePersistenceContext,
  ): Promise<boolean>;

  /** The resources of the list that have an active maintenance (started and not finished). */
  activeResourceIds(resourceIds: number[], now: Date): Promise<Set<number>>;

  /** The active maintenances (started and not finished) of the resources, earliest start first. */
  activeOf(resourceIds: number[], now: Date): Promise<ResourceMaintenanceRecord[]>;

  /** Distinct resources with an unfinished maintenance whose start lies in (after, until]. */
  resourceIdsStartedBetween(after: Date, until: Date): Promise<number[]>;

  /** The resources of the list a user is introducer or maintainer of, directly or through a group. */
  introducerManagedResourceIds(
    userId: number,
    resourceIds: number[],
    context?: ResourcePersistenceContext,
  ): Promise<Set<number>>;

  /** Whether the user holds an introducer grant on the resource (checked first) or one of its groups. */
  lookupMaintenanceAccess(
    userId: number,
    resourceId: number,
    context?: ResourcePersistenceContext,
  ): Promise<MaintenanceAccessLookup>;

  createManual(
    input: CreateManualMaintenanceInput,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRecord>;

  /** Null when the resource does not exist. */
  createFromSchedule(
    input: CreateScheduledMaintenanceInput,
    context?: ResourcePersistenceContext,
  ): Promise<ResourceMaintenanceRecord | null>;

  /**
   * Finish a started, unfinished maintenance atomically: completedAt and endTime become `completedAt`. Null when the
   * maintenance is missing, already finished (e.g. by a concurrent finish) or starts after `completedAt`.
   */
  markFinished(
    maintenanceId: number,
    completedAt: Date,
    completedByUserId?: number,
  ): Promise<ResourceMaintenanceRecord | null>;
}
