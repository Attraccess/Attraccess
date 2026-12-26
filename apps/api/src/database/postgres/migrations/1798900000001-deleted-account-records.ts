import { Logger } from '@nestjs/common';
import { MigrationInterface, QueryRunner } from 'typeorm';

const DELETED_USERS = `(SELECT "id" FROM "user" WHERE "deletedAt" IS NOT NULL)`;

/** Tables whose rows belong to the person in their `userId`. */
const OWNED_TABLES = [
  'authentication_detail',
  'session',
  'dashboard_pin',
  'passkey',
  'passkey_challenge',
  'password_history',
  'two_factor_recovery_code',
  'two_factor_admin_code',
  'two_factor_recovery_request',
  'two_factor_user_state',
  'two_factor_identity_check',
  'api_token',
  'mcp_oauth_grant',
  'push_subscription',
  'notification_preference',
  'user_notification',
  'user_role',
  'resource_introducer',
  'project_members',
  'form_image_handoff',
] as const;

/** In this order: a card's pending reset is found through the card. */
const STATEMENTS: readonly { readonly table: string; readonly sql: string }[] = [
  {
    table: 'nfc_card_pending_change',
    sql: `DELETE FROM "nfc_card_pending_change"
          WHERE ("kind" = 'enroll' AND "userId" IN ${DELETED_USERS})
             OR ("kind" = 'reset' AND "cardId" IN (SELECT "id" FROM "nfc_card" WHERE "userId" IN ${DELETED_USERS}))`,
  },
  { table: 'nfc_card', sql: `DELETE FROM "nfc_card" WHERE "userId" IN ${DELETED_USERS}` },
  ...OWNED_TABLES.map((table) => ({ table, sql: `DELETE FROM "${table}" WHERE "userId" IN ${DELETED_USERS}` })),
  {
    table: 'project_invitations',
    sql: `DELETE FROM "project_invitations"
          WHERE "inviterId" IN ${DELETED_USERS} OR "invitedUserId" IN ${DELETED_USERS}`,
  },
  {
    // Images without a submission are then removed by the cleanup job; the others stay with the answers.
    table: 'form_image (detached)',
    sql: `UPDATE "form_image" SET
            "userId" = CASE WHEN "userId" IN ${DELETED_USERS} THEN NULL ELSE "userId" END,
            "uploadedByUserId" = CASE WHEN "uploadedByUserId" IN ${DELETED_USERS} THEN NULL ELSE "uploadedByUserId" END
          WHERE "userId" IN ${DELETED_USERS} OR "uploadedByUserId" IN ${DELETED_USERS}`,
  },
];

/**
 * Deleting an account now removes the person's cards, credentials, rights and other personal records. This does the
 * same for accounts that were deleted earlier, so their cards can be enrolled again. Billing, usage, form answers,
 * projects, introductions, maintenance and messages stay with the anonymized user. Only counts and user ids are logged.
 *
 * `down` restores nothing.
 */
export class DeletedAccountRecords1798900000001 implements MigrationInterface {
  name = 'DeletedAccountRecords1798900000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const users: { id: number }[] = await queryRunner.query(
      `SELECT "id" FROM "user" WHERE "deletedAt" IS NOT NULL ORDER BY "id"`,
    );
    if (!users.length) return;
    const changed: string[] = [];
    for (const { table, sql } of STATEMENTS) {
      const [{ count }]: { count: number }[] = await queryRunner.query(
        `WITH "changed" AS (${sql} RETURNING 1) SELECT count(*)::int AS "count" FROM "changed"`,
      );
      if (count) changed.push(`${table}: ${count}`);
    }
    if (!changed.length) return;
    new Logger('DeletedAccountRecords').warn(
      `Removed the personal records of deleted accounts (user ids ${users.map(({ id }) => id).join(', ')}): ` +
        changed.join(', '),
    );
  }

  public async down(): Promise<void> {
    // The removed records are gone for good.
  }
}
