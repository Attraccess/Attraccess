import { ResourceUsageAction } from '@attraccess/application-models';
import { ResourceUsage } from '@attraccess/database-entities';
import type { EntityManager } from 'typeorm';
import { UserNotFoundException } from '../../../exceptions/user.notFound.exception';
import type { PendingSessionDraft } from '../../../resources/usage/usage-session-store.port';

/** Writes a session that is not published yet, at the billing factor its user has right now. */
export async function createPending(manager: EntityManager, draft: PendingSessionDraft): Promise<ResourceUsage> {
  const { resourceId, userId } = draft;
  const usageData: Partial<ResourceUsage> = {
    resourceId,
    usageAction: ResourceUsageAction.Usage,
    userId,
    startTime: draft.startTime,
    startNotes: draft.startNotes,
    endTime: null,
    endNotes: null,
    isFinalized: false,
    lifecyclePending: true,
    sessionDurationCreditsPerMinute: draft.sessionDurationCreditsPerMinute,
    operatingDurationCreditsPerMinute: draft.operatingDurationCreditsPerMinute,
    creditsPerUsage: draft.creditsPerUsage,
    meterRates: draft.meterRates,
  };
  if (draft.supervisorUserId !== undefined) usageData.supervisorUserId = draft.supervisorUserId;
  if (draft.projectId !== undefined) usageData.projectId = draft.projectId;
  if (draft.autoEndAt) {
    usageData.autoEndAt = draft.autoEndAt;
    usageData.maxAutoEndAt = draft.maxAutoEndAt ?? null;
    usageData.estimatedDurationMinutes = draft.estimatedDurationMinutes ?? null;
    usageData.autoEndWarnedOffsetMinutes = draft.autoEndWarnedOffsetMinutes ?? null;
  }

  const { identifiers } = await manager.createQueryBuilder().insert().into(ResourceUsage).values(usageData).execute();

  const createdSession = await manager.findOne(ResourceUsage, {
    where: { id: identifiers[0].id as number },
    relations: { resource: true, user: true, project: true },
  });
  // The account was deleted while this session was being started; the caller's transaction takes the row back.
  if (!createdSession?.user) throw new UserNotFoundException(userId);

  // Use the user read inside this transaction, not the potentially stale authentication object.
  createdSession.billingFactor = createdSession.user.billingFactor;
  await manager.update(ResourceUsage, createdSession.id, { billingFactor: createdSession.billingFactor });
  return createdSession;
}
