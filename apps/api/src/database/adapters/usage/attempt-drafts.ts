import { FormFieldType, parseFormImageIds, type UsageLifecycleAttempt } from '@attraccess/application-models';
import { FormImage } from '@attraccess/database-entities';
import { EntityManager, In, IsNull } from 'typeorm';
import { FormImageUnavailableError } from '../../../resources/usage/usage-session-store.port';

/** Makes the locks that the flow of this session change asked of iPads the state of those iPads. */
export async function applyIpadLocks(manager: EntityManager, attemptId: string): Promise<void> {
  await manager.query(
    `UPDATE "companion_device" "device" SET "locked" = ("lock".value ->> 'locked')::boolean
     FROM "resource_usage_lifecycle_attempt" "attempt", jsonb_each("attempt"."companionLocks") "lock"
     WHERE "attempt"."id" = $1 AND "device"."id" = "lock".key::integer`,
    [attemptId],
  );
}

/**
 * Hands the images an answer lists to the saved submission, in the same transaction. An image that is gone, already
 * attached or not the submitter's stops the whole change.
 */
export async function attachFormImages(
  manager: EntityManager,
  submissionId: number,
  submission: UsageLifecycleAttempt['formSubmissions'][number],
): Promise<void> {
  const ids = Object.values(submission.data)
    .filter((answer) => answer.fieldDefinition.type === FormFieldType.IMAGE)
    .flatMap((answer) => parseFormImageIds(answer.value));
  if (!ids.length) return;
  const result = await manager.update(
    FormImage,
    { id: In(ids), submissionId: IsNull(), userId: submission.userId ?? -1 },
    { submissionId },
  );
  if (result.affected !== new Set(ids).size) throw new FormImageUnavailableError();
}
