import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import {
  ApiToken,
  ApiTokenPermission,
  CompanionDevice,
  Conversation,
  ConversationParticipant,
  DashboardPin,
  EmailTemplate,
  Message,
  NFCCard,
  NFCCardPendingChange,
  NotificationPreference,
  OperationalAlert,
  Passkey,
  PasskeyChallenge,
  PasswordHistory,
  PasswordPolicyOverride,
  Permission,
  PushSubscription,
  Role,
  RoleNetworkAction,
  StatisticsSavedView,
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
  User,
  UserNotification,
  UserRole,
} from '@attraccess/database-entities';
import { EmailTemplateType, PasswordPolicyRole, UserRoleSource } from '@attraccess/application-models';
import { ensureEntity } from '../seed-storage.test-fixture';
export async function migrationIdentityNotificationSeeds(dataSource: DataSource, seedTag: string, primaryUser: User) {
  const nfcCardRepo = dataSource.getRepository(NFCCard);

  const nfcCardPendingChangeRepo = dataSource.getRepository(NFCCardPendingChange);

  const emailTemplateRepo = dataSource.getRepository(EmailTemplate);

  const passwordHistoryRepo = dataSource.getRepository(PasswordHistory);

  const passwordPolicyOverrideRepo = dataSource.getRepository(PasswordPolicyOverride);

  const conversationRepo = dataSource.getRepository(Conversation);

  const conversationParticipantRepo = dataSource.getRepository(ConversationParticipant);

  const messageRepo = dataSource.getRepository(Message);

  const notificationPreferenceRepo = dataSource.getRepository(NotificationPreference);

  const pushSubscriptionRepo = dataSource.getRepository(PushSubscription);

  const companionDeviceRepo = dataSource.getRepository(CompanionDevice);

  const passkeyRepo = dataSource.getRepository(Passkey);

  const passkeyChallengeRepo = dataSource.getRepository(PasskeyChallenge);

  const apiTokenRepo = dataSource.getRepository(ApiToken);

  const apiTokenPermissionRepo = dataSource.getRepository(ApiTokenPermission);

  const permissionRepo = dataSource.getRepository(Permission);

  const roleRepo = dataSource.getRepository(Role);

  const userRoleRepo = dataSource.getRepository(UserRole);

  await ensureEntity(nfcCardRepo, () => ({
    uid: `seed-uid-${seedTag}`,
    keyNo: 1,
    key: `seed-key-${seedTag}`,
    user: primaryUser,
  }));

  await ensureEntity(nfcCardPendingChangeRepo, () => ({
    uid: `seed-pending-uid-${seedTag}`,
    kind: 'enroll' as const,
    userId: primaryUser.id,
    cardId: null,
    keyNo: 2,
    key: `seed-pending-key-${seedTag}`,
    actorId: primaryUser.id,
  }));

  await ensureEntity(emailTemplateRepo, () => ({
    type: EmailTemplateType.VERIFY_EMAIL,
    subject: 'Verify your email',
    body: 'Hello {{name}}',
    variables: ['{{name}}', '{{url}}'],
  }));

  await ensureEntity(passwordHistoryRepo, () => ({
    userId: primaryUser.id,
    passwordHash: `$2b$04$seed.${seedTag}.placeholder.bcrypt.hash.value.padding`,
  }));

  await ensureEntity(passwordPolicyOverrideRepo, () => ({
    role: PasswordPolicyRole.ADMIN,
    minLength: 16,
    maxLength: null,
    allowAllUnicode: null,
    requireUppercase: null,
    requireLowercase: null,
    requireDigit: null,
    requireSpecial: null,
    checkHIBP: null,
    checkCommonPasswords: null,
    minZxcvbnScore: null,
    historySize: null,
  }));

  const conversation = await ensureEntity(conversationRepo, () => ({}));

  await ensureEntity(conversationParticipantRepo, () => ({
    conversationId: conversation.id,
    userId: primaryUser.id,
    lastReadAt: null,
  }));

  await ensureEntity(messageRepo, () => ({
    conversationId: conversation.id,
    senderId: primaryUser.id,
    content: 'Seed message',
    referenceType: null,
    referenceId: null,
    referenceLabel: null,
    referenceUrl: null,
  }));

  await ensureEntity(notificationPreferenceRepo, () => ({
    userId: primaryUser.id,
    messagesEmailOnOffline: true,
    messagesPushEnabled: true,
  }));

  // ATT-1164: system alerts and the notification centre.
  await ensureEntity(dataSource.getRepository(OperationalAlert), () => ({
    key: `email.smtp.delivery_failed:${seedTag}`,
    type: 'email.smtp.delivery_failed',
    severity: 'critical',
    status: 'open',
    scope: 'global',
    requiredPermission: 'system.settings.manage',
    titleKey: 'email.smtp.delivery_failed.title',
    titleParams: {},
    bodyKey: 'email.smtp.delivery_failed.body',
    bodyParams: {},
    link: '/settings/email',
    detail: 'ECONNREFUSED',
    minOccurrences: 2,
    openAfterMs: 0,
    withoutEmail: true,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
    occurrenceCount: 2,
    openedAt: new Date(),
    failingInstances: {},
  }));

  await ensureEntity(dataSource.getRepository(UserNotification), () => ({
    userId: primaryUser.id,
    category: 'system_alerts',
    title: 'Sending email fails',
    body: 'Attraccess cannot reach the SMTP server.',
    url: '/settings/email',
    severity: 'critical',
    alertKey: `email.smtp.delivery_failed:${seedTag}`,
  }));

  await ensureEntity(dataSource.getRepository(DashboardPin), () => ({
    userId: primaryUser.id,
    itemType: 'page' as const,
    itemId: '/resources',
    position: 0,
  }));

  await ensureEntity(dataSource.getRepository(StatisticsSavedView), () => ({
    userId: primaryUser.id,
    name: `Seed view ${seedTag}`,
    nameKey: `seed view ${seedTag}`,
    period: 'last12m' as const,
    userIds: [primaryUser.id],
    resourceIds: [],
  }));

  await ensureEntity(pushSubscriptionRepo, () => ({
    userId: primaryUser.id,
    endpoint: `https://push.example.com/seed-${seedTag}`,
    p256dh: 'seed-p256dh-key',
    auth: 'seed-auth-secret',
    userAgent: 'Seed Browser/1.0',
    lastSeenAt: null,
  }));

  await ensureEntity(companionDeviceRepo, () => ({
    name: `Seed Companion ${seedTag}`,
    tokenHash: '$2b$10$seed.hash.placeholder.for.migration.testing.only',
  }));

  await ensureEntity(passkeyRepo, () => ({
    userId: primaryUser.id,
    credentialId: `seed-credential-${seedTag}`,
    publicKey: 'seed-cose-public-key',
    counter: 0,
    transports: 'internal,hybrid',
    name: `Seed Passkey ${seedTag}`,
    backedUp: true,
    lastUsedAt: null,
  }));

  await ensureEntity(passkeyChallengeRepo, () => ({
    challenge: `seed-challenge-${seedTag}`,
    userId: primaryUser.id,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  }));

  const apiToken = await ensureEntity(apiTokenRepo, () => ({
    userId: primaryUser.id,
    name: `Seed API token ${seedTag}`,
    tokenHash: `seed-api-token-hash-${seedTag}`,
    lastUsedAt: null,
    expiresAt: null,
    revokedAt: null,
  }));

  const [permission] = await permissionRepo.find({ take: 1, order: { key: 'ASC' } });

  if (!permission) throw new Error('Failed to seed an API token permission');

  await ensureEntity(apiTokenPermissionRepo, () => ({ apiTokenId: apiToken.id, permissionKey: permission.key }));

  const userRole = await roleRepo.findOne({ where: { key: 'user' } });

  if (userRole) {
    await ensureEntity(userRoleRepo, () => ({
      userId: primaryUser.id,
      roleId: userRole.id,
      source: UserRoleSource.MANUAL,
      ssoProviderType: null,
      ssoProviderId: null,
      externalValue: null,
    }));

    await ensureEntity(dataSource.getRepository(RoleNetworkAction), () => ({
      roleId: userRole.id,
      action: 'usage.start',
    }));
  }

  await seedTwoFactorRecovery(dataSource, seedTag, primaryUser);
}

/** One row in each table of the two-factor recovery (ATT-1471). */
async function seedTwoFactorRecovery(dataSource: DataSource, seedTag: string, primaryUser: User) {
  const now = new Date();
  const later = new Date(now.getTime() + 3_600_000);
  await ensureEntity(dataSource.getRepository(TwoFactorRecoveryCode), () => ({
    userId: primaryUser.id,
    codeHash: `seed-recovery-hash-${seedTag}`,
  }));
  await ensureEntity(dataSource.getRepository(TwoFactorAdminCode), () => ({
    userId: primaryUser.id,
    codeHash: `seed-admin-hash-${seedTag}`,
    issuerId: null,
    issuedAt: now,
    expiresAt: later,
    consumedAt: null,
  }));
  await ensureEntity(dataSource.getRepository(TwoFactorRecoveryRequest), () => ({
    userId: primaryUser.id,
    requesterId: primaryUser.id,
    method: 'in_person',
    reason: `Seed recovery ${seedTag}`,
    status: 'pending',
    expiresAt: later,
  }));
  await ensureEntity(dataSource.getRepository(TwoFactorUserState), () => ({
    userId: primaryUser.id,
    passwordResetByEmailAt: null,
    passwordSetByAdminAt: null,
    adminCodeIssuedAt: now,
    recoveryPending: false,
  }));
  await ensureEntity(dataSource.getRepository(TwoFactorIdentityCheck), () => ({
    id: randomUUID(),
    adminId: primaryUser.id,
    userId: primaryUser.id,
    readerId: 1,
    status: 'armed',
    armedAt: now,
    armedUntil: later,
  }));
}
