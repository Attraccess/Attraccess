import {
  ApiToken,
  AuthenticationDetail,
  DashboardPin,
  FormImage,
  FormImageHandoff,
  McpOAuthGrant,
  NFCCard,
  NFCCardPendingChange,
  NotificationPreference,
  Passkey,
  PasskeyChallenge,
  PasswordHistory,
  ProjectInvitation,
  ProjectMember,
  PushSubscription,
  ResourceIntroducer,
  Session,
  StatisticsSavedView,
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
  UserNotification,
  UserRole,
} from '@attraccess/database-entities';
import { Any, type EntityManager, type EntityTarget } from 'typeorm';

/** Rows that belong to the person in their `userId`. Rows where they only acted for somebody else stay. */
const OWNED_RECORDS: readonly EntityTarget<{ userId: number }>[] = [
  AuthenticationDetail,
  Session,
  DashboardPin,
  StatisticsSavedView,
  Passkey,
  PasskeyChallenge as EntityTarget<{ userId: number }>,
  PasswordHistory,
  TwoFactorRecoveryCode,
  TwoFactorAdminCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
  TwoFactorIdentityCheck,
  // Their permissions and tokens cascade in the database.
  ApiToken,
  McpOAuthGrant,
  PushSubscription,
  NotificationPreference,
  UserNotification,
  UserRole,
  ResourceIntroducer,
  ProjectMember,
  FormImageHandoff,
];

/**
 * Removes what deleted accounts leave behind. The user rows stay (soft delete), so their ON DELETE CASCADE never
 * fires. Billing, usage, form answers, projects, introductions, maintenance and messages stay with the anonymized
 * user. The migration DeletedAccountRecords1798900000001 applied the same rules to accounts deleted earlier.
 */
export async function removePersonalRecords(manager: EntityManager, userIds: readonly number[]): Promise<void> {
  // One array parameter instead of In(): PostgreSQL takes at most 65535 parameters.
  const userId = Any(userIds);
  const cards = await manager.find(NFCCard, { where: { user: { id: userId } }, select: { id: true } });
  if (cards.length) {
    const cardIds = Any(cards.map((card) => card.id));
    await manager.delete(NFCCardPendingChange, { kind: 'reset', cardId: cardIds });
    await manager.delete(NFCCard, { id: cardIds });
  }
  // Other people's interrupted enrollments of the same card stay.
  await manager.delete(NFCCardPendingChange, { kind: 'enroll', userId });

  for (const entity of OWNED_RECORDS) await manager.delete(entity, { userId });
  await manager.delete(ProjectInvitation, { inviterId: userId });
  await manager.delete(ProjectInvitation, { invitedUserId: userId });

  // The cleanup job then removes the images no submission uses; the others stay with the answers.
  await manager.update(FormImage, { userId }, { userId: null });
  await manager.update(FormImage, { uploadedByUserId: userId }, { uploadedByUserId: null });
}
