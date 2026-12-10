import type {
  MaintenanceScheduleRecord,
  ResourceActorUser,
  ResourceMaintenanceRecord,
  ResourceMaintenanceRequestRecord,
} from '@attraccess/application-models';
import { toUserSummaryRelation } from '@attraccess/application-models';
import type { ScheduleProgress } from '../evaluation/schedule-progress';
import type { UserSummaryDto } from '../../../users-and-auth/users/dtos/paginatedUsersResponse.dto';
import type {
  MaintenanceScheduleProgress,
  ResourceMaintenance,
  ResourceMaintenanceRequest,
  ResourceMaintenanceSchedule,
} from './maintenance-records.dto';

/** The user shown next to an action, as the user summary: nothing that is not named there can reach the client. */
export function toActorUserDto(user: ResourceActorUser | null | undefined): UserSummaryDto | null | undefined {
  return toUserSummaryRelation(user);
}

export function toMaintenanceDto(record: ResourceMaintenanceRecord): ResourceMaintenance {
  const dto: ResourceMaintenance = {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    resourceId: record.resourceId,
    startTime: record.startTime,
    endTime: record.endTime,
    reason: record.reason,
    completedAt: record.completedAt,
  };
  if (record.createdByUser !== undefined) dto.createdByUser = toActorUserDto(record.createdByUser);
  if (record.completedByUser !== undefined) dto.completedByUser = toActorUserDto(record.completedByUser);
  return dto;
}

export function toMaintenanceRequestDto(record: ResourceMaintenanceRequestRecord): ResourceMaintenanceRequest {
  const dto: ResourceMaintenanceRequest = {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    resourceId: record.resourceId,
    reason: record.reason,
    status: record.status,
    resolvedAt: record.resolvedAt,
  };
  if (record.createdByUser !== undefined) dto.createdByUser = toActorUserDto(record.createdByUser);
  if (record.resolvedByUser !== undefined) dto.resolvedByUser = toActorUserDto(record.resolvedByUser);
  if (record.resultingMaintenance !== undefined) {
    dto.resultingMaintenance = record.resultingMaintenance ? toMaintenanceDto(record.resultingMaintenance) : null;
  }
  return dto;
}

/** Keeps `undefined` (relation not loaded) and `null` (no config) apart from a mapped value. */
const mapConfig = <T, R>(config: T | null | undefined, map: (config: T) => R): R | null | undefined =>
  config ? map(config) : (config as null | undefined);

function toScheduleProgressDto({ dueAt, ...progress }: ScheduleProgress): MaintenanceScheduleProgress {
  return { ...progress, ...(dueAt && { dueAt: dueAt.toISOString() }) };
}

export function toMaintenanceScheduleDto(
  record: MaintenanceScheduleRecord,
  progress?: ScheduleProgress,
): ResourceMaintenanceSchedule {
  return {
    ...(progress && { progress: toScheduleProgressDto(progress) }),
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    resourceId: record.resourceId,
    name: record.name,
    triggerType: record.triggerType,
    durationBasis: record.durationBasis,
    enabled: record.enabled,
    usageHoursConfig: mapConfig(record.usageHoursConfig, (c) => ({
      id: c.id,
      scheduleId: c.scheduleId,
      duration: c.duration,
      unit: c.unit,
    })),
    usageCountConfig: mapConfig(record.usageCountConfig, (c) => ({
      id: c.id,
      scheduleId: c.scheduleId,
      thresholdSessions: c.thresholdSessions,
    })),
    timeIntervalConfig: mapConfig(record.timeIntervalConfig, (c) => ({
      id: c.id,
      scheduleId: c.scheduleId,
      duration: c.duration,
      unit: c.unit,
    })),
  };
}
