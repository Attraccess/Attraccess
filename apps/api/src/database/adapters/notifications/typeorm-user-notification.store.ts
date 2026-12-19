import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { NotificationSeverity } from '../../../notifications/notification-types';
import type {
  NewUserNotification,
  UserNotificationRecord,
  UserNotificationStore,
} from '../../../notifications/centre/user-notification-store.port';

interface Row {
  id: number;
  userId: number;
  category: string;
  title: string;
  body: string;
  url: string | null;
  severity: string;
  createdAt: Date;
  updatedAt: Date;
  readAt: Date | null;
  alertKey: string | null;
  resolvedAt: Date | null;
  alertFirstSeenAt: Date | null;
  alertLastSeenAt: Date | null;
  alertOccurrenceCount: number | null;
}

const COLUMNS = ['userId', 'category', 'title', 'body', 'url', 'severity'] as const;

/** SQL types of COLUMNS, so a `VALUES` list used in a `SELECT` has the table's types. */
const COLUMN_TYPES = ['int', 'varchar', 'varchar', 'text', 'varchar', 'varchar'];
/** Rows per statement: well below PostgreSQL's 65 535 bind parameters. */
const INSERT_CHUNK = 1000;

/** Columns of one insert, as `($1, $2, …), (…)` with their parameters; `types` adds casts. */
function valuesOf(entries: NewUserNotification[], extra: unknown[] = [], types?: string[]) {
  const parameters: unknown[] = [];
  const width = COLUMNS.length + extra.length;
  const rows = entries.map((entry, index) => {
    parameters.push(...COLUMNS.map((column) => entry[column]), ...extra);
    const placeholders = Array.from({ length: width }, (_, column) => {
      const placeholder = `$${index * width + column + 1}`;
      return types ? `${placeholder}::${types[column]}` : placeholder;
    });
    return `(${placeholders.join(', ')})`;
  });
  return { rows: rows.join(', '), parameters };
}

function chunksOf<T>(items: T[]): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += INSERT_CHUNK)
    chunks.push(items.slice(start, start + INSERT_CHUNK));
  return chunks;
}

const toRecord = (row: Row): UserNotificationRecord => ({
  id: Number(row.id),
  userId: Number(row.userId),
  category: row.category,
  title: row.title,
  body: row.body,
  url: row.url,
  severity: row.severity as NotificationSeverity,
  createdAt: new Date(row.createdAt),
  updatedAt: new Date(row.updatedAt),
  readAt: row.readAt ? new Date(row.readAt) : null,
  alertKey: row.alertKey,
  resolvedAt: row.resolvedAt ? new Date(row.resolvedAt) : null,
  alert:
    row.alertKey && !row.resolvedAt && row.alertFirstSeenAt
      ? {
          key: row.alertKey,
          firstSeenAt: new Date(row.alertFirstSeenAt),
          lastSeenAt: new Date(row.alertLastSeenAt as Date),
          occurrenceCount: Number(row.alertOccurrenceCount),
        }
      : null,
});

/**
 * Entries of alerts open now, decided by the alert itself: an entry a race left unresolved is neither pinned nor kept
 * for ever once its alert is gone.
 */
const OPEN_ALERT =
  `(n."alertKey" IS NOT NULL AND n."resolvedAt" IS NULL AND EXISTS (` +
  `SELECT 1 FROM "operational_alert" oa WHERE oa."key" = n."alertKey" AND oa."status" = 'open'))`;

@Injectable()
export class TypeOrmUserNotificationStore implements UserNotificationStore {
  constructor(@InjectDataSource() private readonly source: DataSource) {}

  async insertMany(entries: NewUserNotification[]): Promise<void> {
    for (const chunk of chunksOf(entries)) {
      const { rows, parameters } = valuesOf(chunk);
      await this.source.query(
        `INSERT INTO "user_notification" ("userId", "category", "title", "body", "url", "severity") VALUES ${rows}`,
        parameters,
      );
    }
  }

  async upsertAlertEntries(alertKey: string, entries: NewUserNotification[], now: Date): Promise<void> {
    for (const chunk of chunksOf(entries)) {
      const { rows, parameters } = valuesOf(chunk, [alertKey, now], [...COLUMN_TYPES, 'varchar', 'timestamptz']);
      // Only while the alert is open: a resolve that won the race against this notification leaves no entry behind.
      await this.source.query(
        `INSERT INTO "user_notification" ("userId", "category", "title", "body", "url", "severity", "alertKey", "createdAt") ` +
          `SELECT * FROM (VALUES ${rows}) AS v ` +
          `WHERE EXISTS (SELECT 1 FROM "operational_alert" oa WHERE oa."key" = v.column7 AND oa."status" = 'open') ` +
          `ON CONFLICT ("userId", "alertKey") WHERE "alertKey" IS NOT NULL AND "resolvedAt" IS NULL DO UPDATE SET ` +
          `"title" = EXCLUDED."title", "body" = EXCLUDED."body", "url" = EXCLUDED."url", "severity" = EXCLUDED."severity", ` +
          `"updatedAt" = EXCLUDED."createdAt", "readAt" = NULL`,
        parameters,
      );
    }
  }

  async resolveAlertEntries(alertKey: string, now: Date): Promise<number[]> {
    const [rows] = (await this.source.query(
      `UPDATE "user_notification" SET "resolvedAt" = $2, "updatedAt" = $2 ` +
        `WHERE "alertKey" = $1 AND "resolvedAt" IS NULL RETURNING "userId"`,
      [alertKey, now],
    )) as [Array<{ userId: number }>, number];
    return rows.map((row) => Number(row.userId));
  }

  async list(userId: number, page: number, limit: number): Promise<{ items: UserNotificationRecord[]; total: number }> {
    const rows = (await this.source.query(
      `SELECT n.*, a."firstSeenAt" AS "alertFirstSeenAt", a."lastSeenAt" AS "alertLastSeenAt", ` +
        `a."occurrenceCount" AS "alertOccurrenceCount" ` +
        `FROM "user_notification" n ` +
        `LEFT JOIN "operational_alert" a ON a."key" = n."alertKey" AND n."resolvedAt" IS NULL AND a."status" = 'open' ` +
        `WHERE n."userId" = $1 ` +
        `ORDER BY CASE WHEN a."key" IS NOT NULL THEN 0 ELSE 1 END, n."updatedAt" DESC, n."id" DESC ` +
        `LIMIT $2 OFFSET $3`,
      [userId, limit, (page - 1) * limit],
    )) as Row[];
    const [{ total }] = (await this.source.query(
      `SELECT COUNT(*)::int AS "total" FROM "user_notification" WHERE "userId" = $1`,
      [userId],
    )) as Array<{ total: number }>;
    return { items: rows.map(toRecord), total };
  }

  async unreadCount(userId: number): Promise<number> {
    const [{ count }] = (await this.source.query(
      `SELECT COUNT(*)::int AS "count" FROM "user_notification" WHERE "userId" = $1 AND "readAt" IS NULL`,
      [userId],
    )) as Array<{ count: number }>;
    return count;
  }

  async markRead(userId: number, id: number, now: Date): Promise<boolean> {
    const [rows] = (await this.source.query(
      `UPDATE "user_notification" SET "readAt" = COALESCE("readAt", $3) WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
      [id, userId, now],
    )) as [unknown[], number];
    return rows.length > 0;
  }

  async markAllRead(userId: number, now: Date): Promise<number> {
    const [, count] = (await this.source.query(
      `UPDATE "user_notification" SET "readAt" = $2 WHERE "userId" = $1 AND "readAt" IS NULL`,
      [userId, now],
    )) as [unknown, number];
    return count;
  }

  async deleteCreatedBefore(cutoff: Date, batch: number): Promise<number> {
    const [, count] = (await this.source.query(
      `DELETE FROM "user_notification" WHERE "id" IN (` +
        `SELECT n."id" FROM "user_notification" n WHERE n."createdAt" < $1 AND n."updatedAt" < $1 AND NOT ${OPEN_ALERT} LIMIT $2)`,
      [cutoff, batch],
    )) as [unknown, number];
    return count;
  }
}
