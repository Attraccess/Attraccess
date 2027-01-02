import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  OperationalAlertOccurrence,
  OperationalAlertRecord,
  OperationalAlertStatus,
  OperationalAlertStore,
} from '../../../operational-alerts/operational-alert-store.port';
import type {
  OperationalAlertScope,
  OperationalAlertSeverity,
} from '../../../operational-alerts/operational-alert.types';

interface Row {
  key: string;
  type: string;
  severity: string;
  status: string;
  scope: string;
  requiredPermission: string;
  titleKey: string;
  titleParams: Record<string, string | number>;
  bodyKey: string;
  bodyParams: Record<string, string | number>;
  link: string | null;
  detail: string | null;
  minOccurrences: number;
  openAfterMs: number;
  withoutEmail: boolean;
  firstSeenAt: Date;
  lastSeenAt: Date;
  occurrenceCount: number;
  openedAt: Date | null;
  lastNotifiedAt: Date | null;
  notificationCount: number;
  failingInstances: Record<string, string>;
}

const date = (value: Date | string | null) => (value ? new Date(value) : null);

const toRecord = (row: Row): OperationalAlertRecord => ({
  key: row.key,
  type: row.type,
  severity: row.severity as OperationalAlertSeverity,
  status: row.status as OperationalAlertStatus,
  scope: row.scope as OperationalAlertScope,
  requiredPermission: row.requiredPermission,
  titleKey: row.titleKey,
  titleParams: row.titleParams ?? {},
  bodyKey: row.bodyKey,
  bodyParams: row.bodyParams ?? {},
  link: row.link,
  detail: row.detail,
  minOccurrences: Number(row.minOccurrences),
  openAfterMs: Number(row.openAfterMs),
  withoutEmail: row.withoutEmail === true,
  firstSeenAt: date(row.firstSeenAt) as Date,
  lastSeenAt: date(row.lastSeenAt) as Date,
  occurrenceCount: Number(row.occurrenceCount),
  openedAt: date(row.openedAt),
  lastNotifiedAt: date(row.lastNotifiedAt),
  notificationCount: Number(row.notificationCount),
  failingInstances: row.failingInstances ?? {},
});

/** Rows of an UPDATE or DELETE … RETURNING (TypeORM's runner answers `[rows, count]` for them). */
function changed(result: unknown): Row[] {
  return (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as Row[];
}

/**
 * The shared state of operational alerts in PostgreSQL (ATT-1164). Each method is one statement; the database's row
 * locks make concurrent transitions (open, claim, delete) happen once, on whichever caller gets there first.
 */
@Injectable()
export class TypeOrmOperationalAlertStore implements OperationalAlertStore {
  constructor(@InjectDataSource() private readonly source: DataSource) {}

  async recordOccurrence(occurrence: OperationalAlertOccurrence, now: Date): Promise<OperationalAlertRecord> {
    const instances = occurrence.instanceId ? { [occurrence.instanceId]: now.toISOString() } : {};
    const rows = (await this.source.query(
      `INSERT INTO "operational_alert" (` +
        `"key", "type", "severity", "status", "scope", "requiredPermission", "titleKey", "titleParams", "bodyKey", ` +
        `"bodyParams", "link", "detail", "minOccurrences", "openAfterMs", "withoutEmail", "firstSeenAt", "lastSeenAt", ` +
        `"occurrenceCount", "failingInstances") ` +
        `VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10, $11, $12, $13, $14, $17, $15, 1, $16::jsonb) ` +
        `ON CONFLICT ("key") DO UPDATE SET ` +
        `"severity" = EXCLUDED."severity", "requiredPermission" = EXCLUDED."requiredPermission", ` +
        `"titleKey" = EXCLUDED."titleKey", "titleParams" = EXCLUDED."titleParams", ` +
        `"bodyKey" = EXCLUDED."bodyKey", "bodyParams" = EXCLUDED."bodyParams", "link" = EXCLUDED."link", ` +
        `"detail" = COALESCE(EXCLUDED."detail", "operational_alert"."detail"), ` +
        `"minOccurrences" = EXCLUDED."minOccurrences", "openAfterMs" = EXCLUDED."openAfterMs", ` +
        `"withoutEmail" = EXCLUDED."withoutEmail", "lastSeenAt" = EXCLUDED."lastSeenAt", ` +
        `"occurrenceCount" = "operational_alert"."occurrenceCount" + 1, ` +
        `"failingInstances" = "operational_alert"."failingInstances" || EXCLUDED."failingInstances" ` +
        `RETURNING *`,
      [
        occurrence.key,
        occurrence.type,
        occurrence.severity,
        occurrence.scope,
        occurrence.requiredPermission,
        occurrence.titleKey,
        JSON.stringify(occurrence.titleParams),
        occurrence.bodyKey,
        JSON.stringify(occurrence.bodyParams),
        occurrence.link,
        occurrence.detail,
        occurrence.minOccurrences,
        occurrence.openAfterMs,
        occurrence.withoutEmail,
        now,
        JSON.stringify(instances),
        occurrence.failingSince,
      ],
    )) as Row[];
    return toRecord(rows[0]);
  }

  async openIfDue(key: string, now: Date): Promise<OperationalAlertRecord | null> {
    const rows = changed(
      await this.source.query(
        `UPDATE "operational_alert" SET "status" = 'open', "openedAt" = $2 ` +
          `WHERE "key" = $1 AND "status" = 'pending' AND "occurrenceCount" >= "minOccurrences" ` +
          `AND "firstSeenAt" <= $2::timestamptz - ("openAfterMs" * interval '1 millisecond') RETURNING *`,
        [key, now],
      ),
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async openDuePending(now: Date): Promise<OperationalAlertRecord[]> {
    const rows = changed(
      await this.source.query(
        `UPDATE "operational_alert" SET "status" = 'open', "openedAt" = $1 ` +
          `WHERE "status" = 'pending' AND "occurrenceCount" >= "minOccurrences" ` +
          `AND "firstSeenAt" <= $1::timestamptz - ("openAfterMs" * interval '1 millisecond') ` +
          // Seen failing over at least half the window, so a short burst of reports alone does not open it.
          `AND "lastSeenAt" >= "firstSeenAt" + ("openAfterMs" / 2 * interval '1 millisecond') RETURNING *`,
        [now],
      ),
    );
    return rows.map(toRecord);
  }

  async claimNotification(key: string, now: Date, windowMs: number): Promise<OperationalAlertRecord | null> {
    const rows = changed(
      await this.source.query(
        `UPDATE "operational_alert" SET "lastNotifiedAt" = $2, "notificationCount" = "notificationCount" + 1 ` +
          `WHERE "key" = $1 AND "status" = 'open' ` +
          `AND ("lastNotifiedAt" IS NULL OR "lastNotifiedAt" <= $2::timestamptz - ($3 * interval '1 millisecond')) ` +
          `RETURNING *`,
        [key, now, windowMs],
      ),
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async remove(key: string): Promise<OperationalAlertRecord | null> {
    const rows = changed(
      await this.source.query(`DELETE FROM "operational_alert" WHERE "key" = $1 RETURNING *`, [key]),
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async removeAllOfType(type: string): Promise<OperationalAlertRecord[]> {
    const rows = changed(
      await this.source.query(`DELETE FROM "operational_alert" WHERE "type" = $1 RETURNING *`, [type]),
    );
    return rows.map(toRecord);
  }

  async resolve(key: string, instanceId: string): Promise<OperationalAlertRecord | null> {
    await this.source.query(
      `UPDATE "operational_alert" SET "failingInstances" = "failingInstances" - $2::text ` +
        `WHERE "key" = $1 AND "scope" = 'instance' AND "failingInstances" ? $2`,
      [key, instanceId],
    );
    const rows = changed(
      await this.source.query(
        `DELETE FROM "operational_alert" WHERE "key" = $1 ` +
          `AND ("scope" <> 'instance' OR "failingInstances" = '{}'::jsonb) RETURNING *`,
        [key],
      ),
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async pruneInstances(liveInstanceIds: string[]): Promise<OperationalAlertRecord[]> {
    const rows = (await this.source.query(
      `SELECT "key" FROM "operational_alert" WHERE "scope" = 'instance' ` +
        `AND EXISTS (SELECT 1 FROM jsonb_object_keys("failingInstances") AS k(id) WHERE NOT (k.id = ANY($1::text[])))`,
      [liveInstanceIds],
    )) as Array<{ key: string }>;
    const removed: OperationalAlertRecord[] = [];
    for (const { key } of rows) {
      await this.source.query(
        `UPDATE "operational_alert" SET "failingInstances" = COALESCE((` +
          `SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each("failingInstances") AS e WHERE e.key = ANY($2::text[])` +
          `), '{}'::jsonb) WHERE "key" = $1`,
        [key, liveInstanceIds],
      );
      const deleted = await this.deleteIfNoInstanceLeft(key);
      if (deleted) removed.push(deleted);
    }
    return removed;
  }

  async listOpen(): Promise<OperationalAlertRecord[]> {
    const rows = (await this.source.query(
      `SELECT * FROM "operational_alert" WHERE "status" = 'open' ORDER BY "openedAt" ASC, "id" ASC`,
    )) as Row[];
    return rows.map(toRecord);
  }

  async deletePendingSeenBefore(before: Date): Promise<number> {
    const [, count] = (await this.source.query(
      `DELETE FROM "operational_alert" WHERE "status" = 'pending' AND "lastSeenAt" < $1`,
      [before],
    )) as [unknown, number];
    return count;
  }

  async countOpenByType(): Promise<Record<string, number>> {
    const rows = (await this.source.query(
      `SELECT "type", COUNT(*)::int AS "count" FROM "operational_alert" WHERE "status" = 'open' GROUP BY "type"`,
    )) as Array<{ type: string; count: number }>;
    return Object.fromEntries(rows.map((row) => [row.type, row.count]));
  }

  private async deleteIfNoInstanceLeft(key: string): Promise<OperationalAlertRecord | null> {
    const rows = changed(
      await this.source.query(
        `DELETE FROM "operational_alert" WHERE "key" = $1 AND "scope" = 'instance' AND "failingInstances" = '{}'::jsonb RETURNING *`,
        [key],
      ),
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }
}
