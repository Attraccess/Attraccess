import { randomUUID } from 'node:crypto';
import {
  IntroductionHistoryAction,
  ProjectInvitationStatus,
  ProjectMemberRole,
  ResourceFormAction,
  ResourceIntroducerType,
  ResourceType,
  ResourceUsageAction,
} from '@attraccess/application-models';
import {
  ApiToken,
  ApiTokenPermission,
  Attractap,
  BillingTransaction,
  Conversation,
  ConversationParticipant,
  Form,
  FormImage,
  FormImageHandoff,
  FormSubmission,
  McpOAuthGrant,
  McpOAuthToken,
  Message,
  NFCCard,
  NFCCardPendingChange,
  Permission,
  Project,
  ProjectInvitation,
  ProjectMember,
  Resource,
  ResourceIntroduction,
  ResourceIntroductionHistoryItem,
  ResourceMaintenance,
  ResourceMaintenanceRequest,
  ResourceUsage,
  Role,
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryRequest,
  User,
} from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';

const LATER = new Date('2099-01-01T00:00:00Z');

/** Tables a deleted account leaves no row in, and those that keep its rows. */
export const REMOVED_TABLES = [
  'nfc_card',
  'nfc_card_pending_change',
  'authentication_detail',
  'session',
  'dashboard_pin',
  'statistics_saved_view',
  'passkey',
  'passkey_challenge',
  'password_history',
  'two_factor_recovery_code',
  'two_factor_admin_code',
  'two_factor_recovery_request',
  'two_factor_user_state',
  'two_factor_identity_check',
  'api_token',
  'api_token_permission',
  'mcp_oauth_grant',
  'mcp_oauth_token',
  'push_subscription',
  'notification_preference',
  'user_notification',
  'user_role',
  'resource_introducer',
  'project_members',
  'form_image_handoff',
];
export const KEPT_TABLES = [
  'billing_transaction',
  'resource_usage',
  'form_submission',
  'project',
  'resource_introduction',
  'resource_introduction_history_item',
  'resource_maintenance',
  'resource_maintenance_request',
  'conversation_participant',
  'message',
];

/** Tables that name a user and are checked on their own, or keep their rows: counters and the usage journal. */
export const OTHER_TABLES = [
  'project_invitations',
  'form_image',
  'release_decision_counter',
  'resource_usage_recovery',
];

export interface SeededPerson {
  id: number;
  attachedImageId: string;
  unattachedImageId: string;
}

/** Every kind of record a person can leave behind: one row each, for `leaver` and for `stayer`. */
export async function seedPersonalRecords(source: DataSource): Promise<{ leaver: SeededPerson; stayer: SeededPerson }> {
  const save = async <T extends object>(entity: new () => T, row: object): Promise<T> =>
    source.getRepository(entity).save(row as never) as Promise<T>;

  const leaver = await save(User, { username: 'leaver', email: 'leaver@example.test' });
  const stayer = await save(User, { username: 'stayer', email: 'stayer@example.test' });
  const resource = await save(Resource, { name: 'Laser', type: ResourceType.Machine });
  const reader = await save(Attractap, { name: 'Door' });
  const form = await save(Form, { name: 'Checklist', scope: 'resource', resourceId: resource.id });
  const role = await source.getRepository(Role).findOneByOrFail({ key: 'user' });
  const [permission] = await source.getRepository(Permission).find({ take: 1 });
  const conversation = await save(Conversation, {});

  const seedPerson = async (user: User, card: string): Promise<SeededPerson> => {
    const userId = user.id;
    const { id: cardId } = await save(NFCCard, { uid: card, keyNo: 1, key: 'key', user: { id: userId } });
    await save(NFCCardPendingChange, { uid: card, kind: 'reset', userId: null, cardId, keyNo: 1, key: null });
    // For the leaver's card in both cases: another person's enrollment of a deleted card stays.
    await save(NFCCardPendingChange, { uid: '04aa01', kind: 'enroll', userId, cardId: null, keyNo: 1, key: 'enc' });

    const owned: Record<string, object> = {
      authentication_detail: { type: 'local_password' },
      session: { token: `token-${userId}`, expiresAt: LATER },
      dashboard_pin: { itemType: 'page', itemId: '/projects', position: 0 },
      statistics_saved_view: {
        name: 'Mine',
        nameKey: 'mine',
        period: 'last12m',
        userIds: [],
        resourceIds: [],
      },
      passkey: { credentialId: `credential-${userId}`, publicKey: 'public', name: 'Phone' },
      passkey_challenge: { challenge: `challenge-${userId}`, expiresAt: LATER },
      password_history: { passwordHash: 'hash' },
      two_factor_recovery_code: { codeHash: 'hash' },
      two_factor_user_state: {},
      push_subscription: { endpoint: `https://push.example.test/${userId}`, p256dh: 'p', auth: 'a' },
      notification_preference: {},
      user_notification: { category: 'messages', title: 'Title', body: 'Body' },
      user_role: { roleId: role.id },
      resource_introducer: { resourceId: resource.id, type: ResourceIntroducerType.INTRODUCER },
    };
    for (const [table, row] of Object.entries(owned)) {
      await source.getRepository(table).insert({ ...row, userId });
    }
    const token = await save(ApiToken, { userId, name: 'Script', tokenHash: `api-${userId}` });
    await save(ApiTokenPermission, { apiTokenId: token.id, permissionKey: permission.key });
    await save(McpOAuthGrant, {
      id: `grant-${userId}`,
      userId,
      clientId: 'client',
      permissionKeys: [],
      resource: 'https://app.example.test/mcp',
      expiresAt: LATER,
    });
    await save(McpOAuthToken, {
      tokenHash: `access-${userId}`,
      kind: 'access',
      grantId: `grant-${userId}`,
      payload: null,
      expiresAt: LATER,
    });

    await save(Project, { name: `Project ${userId}`, owner: { id: userId } });
    const usage = await save(ResourceUsage, {
      usageAction: ResourceUsageAction.Usage,
      resourceId: resource.id,
      userId,
      startTime: new Date('2026-01-01T08:00:00Z'),
      endTime: new Date('2026-01-01T09:00:00Z'),
    });
    await save(BillingTransaction, { userId, initiatorId: userId, amount: 5, status: 'completed' });
    const submission = await save(FormSubmission, {
      formId: form.id,
      userId,
      resourceUsageId: usage.id,
      action: ResourceFormAction.START,
      data: {},
    });
    await save(ResourceMaintenance, {
      resourceId: resource.id,
      startTime: new Date('2026-01-01T08:00:00Z'),
      createdByUser: { id: userId },
    });
    await save(ResourceMaintenanceRequest, {
      resourceId: resource.id,
      reason: 'Noise',
      createdByUser: { id: userId },
    });
    const introduction = await save(ResourceIntroduction, { resourceId: resource.id, receiverUserId: userId });
    await save(ResourceIntroductionHistoryItem, {
      introductionId: introduction.id,
      action: IntroductionHistoryAction.GRANT,
      performedByUserId: userId,
    });
    await save(ConversationParticipant, { conversationId: conversation.id, userId });
    await save(Message, { conversationId: conversation.id, senderId: userId, content: 'Hello' });

    const handoff = await save(FormImageHandoff, {
      id: randomUUID(),
      tokenHash: `handoff-${userId}`,
      readerId: reader.id,
      userId,
      resourceId: resource.id,
      action: ResourceFormAction.START,
      formId: form.id,
      fieldId: 1,
      maxImages: 3,
      expiresAt: LATER,
    });
    const image = async (submissionId: number | null, uploadedByUserId: number | null) =>
      (
        await save(FormImage, {
          id: randomUUID(),
          userId,
          uploadedByUserId,
          handoffId: handoff.id,
          formId: form.id,
          fieldId: 1,
          submissionId,
          mimeType: 'image/jpeg',
          size: 1,
          width: 1,
          height: 1,
          filename: 'photo.jpg',
        })
      ).id;
    return {
      id: userId,
      attachedImageId: await image(submission.id, userId),
      unattachedImageId: await image(null, null),
    };
  };

  const people = { leaver: await seedPerson(leaver, '04aa01'), stayer: await seedPerson(stayer, '04aa02') };

  // Both ways round, so each person acts for the other once: as administrator, project owner and invited person.
  for (const [actor, subject] of [
    [leaver, stayer],
    [stayer, leaver],
  ]) {
    const project = await source.getRepository(Project).findOneByOrFail({ name: `Project ${actor.id}` });
    await save(ProjectMember, { projectId: project.id, userId: subject.id, role: ProjectMemberRole.VIEWER });
    await save(ProjectInvitation, {
      projectId: project.id,
      inviterId: actor.id,
      invitedUserId: subject.id,
      status: ProjectInvitationStatus.PENDING,
      requestedRole: ProjectMemberRole.VIEWER,
    });
    await save(TwoFactorAdminCode, {
      userId: subject.id,
      issuerId: actor.id,
      codeHash: `code-${subject.id}`,
      issuedAt: new Date(),
      expiresAt: LATER,
    });
    await save(TwoFactorRecoveryRequest, {
      userId: subject.id,
      requesterId: actor.id,
      method: 'in_person',
      reason: 'Lost phone',
      status: 'pending',
      expiresAt: LATER,
    });
    await save(TwoFactorIdentityCheck, {
      id: randomUUID(),
      adminId: actor.id,
      userId: subject.id,
      readerId: reader.id,
      status: 'armed',
      armedAt: new Date(),
      armedUntil: LATER,
    });
  }
  return people;
}

/** All rows of the given tables, in a stable order. */
export async function rowsOf(source: DataSource, tables: readonly string[]): Promise<Record<string, unknown[]>> {
  const rows: Record<string, unknown[]> = {};
  for (const table of tables) {
    rows[table] = (await source.query(`SELECT to_jsonb(t) AS row FROM "${table}" t ORDER BY to_jsonb(t)::text`)).map(
      (item: { row: unknown }) => item.row,
    );
  }
  return rows;
}

/** What must hold once the records of `leaver` are removed, whichever way it happened. */
export async function expectPersonalRecordsRemoved(
  source: DataSource,
  { leaver, stayer }: { leaver: SeededPerson; stayer: SeededPerson },
  before: Record<string, unknown[]>,
  removedTables: readonly (typeof REMOVED_TABLES)[number][] = REMOVED_TABLES,
): Promise<void> {
  const after = await rowsOf(source, [...removedTables, ...KEPT_TABLES]);
  for (const table of removedTables) {
    // One row of the leaver is gone, the other person's is as it was (a card has a pending reset and enrollment too).
    const perPerson = table === 'nfc_card_pending_change' ? 2 : 1;
    expect({ table, before: before[table].length, after: after[table].length }).toEqual({
      table,
      before: 2 * perPerson,
      after: perPerson,
    });
    expect(before[table]).toEqual(expect.arrayContaining(after[table]));
    for (const row of after[table] as { userId?: number }[]) expect(row.userId).not.toBe(leaver.id);
  }
  for (const table of KEPT_TABLES) expect({ table, rows: after[table] }).toEqual({ table, rows: before[table] });

  // Invitations sent and received are both gone.
  expect(await source.query('SELECT 1 FROM "project_invitations"')).toEqual([]);

  const images = await source.getRepository(FormImage).find();
  const image = (id: string) => images.find((candidate) => candidate.id === id);
  expect(images).toHaveLength(4);
  for (const id of [leaver.attachedImageId, leaver.unattachedImageId]) {
    expect(image(id)).toMatchObject({ userId: null, uploadedByUserId: null, handoffId: null });
  }
  expect(image(leaver.attachedImageId)?.submissionId).not.toBeNull();
  expect(image(stayer.attachedImageId)).toMatchObject({ userId: stayer.id, uploadedByUserId: stayer.id });
}
