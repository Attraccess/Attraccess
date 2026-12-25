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
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
  UserNotification,
  UserRole,
} from '@attraccess/database-entities';
import { type EntityManager, type EntityTarget, In } from 'typeorm';

/** Rows that belong to the person in their `userId`. Rows where they only acted for somebody else stay. */
const OWNED_RECORDS: readonly EntityTarget<{ userId: number }>[] = [
  AuthenticationDetail,
  Session,
  DashboardPin,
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
 * Removes what a deleted account leaves behind. The user row stays (soft delete), so its ON DELETE CASCADE never
 * fires. Billing, usage, form answers, projects, introductions, maintenance and messages stay with the anonymized
 * user. The migration DeletedAccountRecords1798900000001 applied the same rules to accounts deleted earlier.
 */
export async function removePersonalRecords(manager: EntityManager, userId: number): Promise<void> {
  const cards = await manager.find(NFCCard, { where: { user: { id: userId } }, select: { id: true } });
  if (cards.length) {
    const cardIds = cards.map((card) => card.id);
    await manager.delete(NFCCardPendingChange, { kind: 'reset', cardId: In(cardIds) });
    await manager.delete(NFCCard, { id: In(cardIds) });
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
