import type {
  IntroductionHistoryRecord,
  IntroductionRecord,
  ResourceGroupRecord,
  UserIntroductionRecord,
} from '@attraccess/application-models';
import type {
  ResourceGroup,
  ResourceIntroduction,
  ResourceIntroductionHistoryItem,
} from '@attraccess/database-entities';
import { toActorUser } from './maintenance-mappers';

export const toGroupRecord = (group: ResourceGroup): ResourceGroupRecord => ({
  id: group.id,
  name: group.name,
  description: group.description,
  retrainingMaxAgeDays: group.retrainingMaxAgeDays,
  retrainingMaxInactivityDays: group.retrainingMaxInactivityDays,
  retrainingBlocksAccess: group.retrainingBlocksAccess,
  isHidden: group.isHidden,
  createdAt: group.createdAt,
  updatedAt: group.updatedAt,
});

export const toHistoryRecord = (item: ResourceIntroductionHistoryItem): IntroductionHistoryRecord => {
  const record: IntroductionHistoryRecord = {
    id: item.id,
    introductionId: item.introductionId,
    action: item.action,
    performedByUserId: item.performedByUserId,
    comment: item.comment ?? null,
    createdAt: item.createdAt,
  };
  if (item.performedByUser !== undefined) record.performedByUser = toActorUser(item.performedByUser);
  return record;
};

export const toIntroductionRecord = (entity: ResourceIntroduction): IntroductionRecord => {
  const record: IntroductionRecord = {
    id: entity.id,
    resourceId: entity.resourceId ?? null,
    resourceGroupId: entity.resourceGroupId ?? null,
    receiverUserId: entity.receiverUserId,
    tutorUserId: entity.tutorUserId ?? null,
    completedAt: entity.completedAt,
    retrainingNotifiedAt: entity.retrainingNotifiedAt ?? null,
    retrainingRequiredAuditedAt: entity.retrainingRequiredAuditedAt ?? null,
    createdAt: entity.createdAt,
  };
  if (entity.receiverUser !== undefined) record.receiverUser = toActorUser(entity.receiverUser);
  if (entity.tutorUser !== undefined) record.tutorUser = toActorUser(entity.tutorUser);
  if (entity.history !== undefined) record.history = entity.history.map(toHistoryRecord);
  if (entity.resourceGroup !== undefined) {
    record.resourceGroup = entity.resourceGroup ? toGroupRecord(entity.resourceGroup) : null;
  }
  return record;
};

const toTargetName = ({ id, name }: { id: number; name: string }) => ({ id, name });

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Expects `resource`, `resourceGroup.resources` and `history` to be loaded. */
export const toUserIntroductionRecord = (entity: ResourceIntroduction): UserIntroductionRecord => {
  const policy = entity.resourceGroup ?? entity.resource;
  // The same order as the access checks: newest first, and the higher id for items of the same moment.
  const [latest] = [...entity.history].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
  return {
    id: entity.id,
    resource: entity.resource ? toTargetName(entity.resource) : null,
    resourceGroup: entity.resourceGroup
      ? {
          ...toTargetName(entity.resourceGroup),
          resources: entity.resourceGroup.resources.map(toTargetName).sort(byName),
        }
      : null,
    latest: latest ? { action: latest.action, comment: latest.comment ?? null, createdAt: latest.createdAt } : null,
    hasRetrainingRule: policy.retrainingMaxAgeDays != null || policy.retrainingMaxInactivityDays != null,
    createdAt: entity.createdAt,
  };
};
