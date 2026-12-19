import type { DataSource } from 'typeorm';
import type { NewUserNotification } from '../../../notifications/centre/user-notification-store.port';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmUserNotificationStore } from './typeorm-user-notification.store';

jest.setTimeout(60_000);

const entry = (userId: number, title: string): NewUserNotification => ({
  userId,
  category: 'messages',
  title,
  body: `${title} body`,
  url: '/messages',
  severity: 'info',
});

describe('TypeOrmUserNotificationStore on real PostgreSQL (ATT-1164)', () => {
  let source: DataSource;
  let store: TypeOrmUserNotificationStore;
  const at = (iso: string) => new Date(iso);

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmUserNotificationStore(source);
    await source.query(
      `INSERT INTO "user" ("id", "username", "email") VALUES (1, 'a', 'a@example.test'), (2, 'b', 'b@example.test')`,
    );
  });

  afterEach(() => closeTestDataSource(source));

  it('stores entries per user, newest first, with an unread count', async () => {
    await store.insertMany([entry(1, 'first'), entry(2, 'other')]);
    await source.query(`UPDATE "user_notification" SET "createdAt" = '2026-01-01', "updatedAt" = '2026-01-01'`);
    await store.insertMany([entry(1, 'second')]);

    const { items, total } = await store.list(1, 1, 10);
    expect(total).toBe(2);
    expect(items.map((item) => item.title)).toEqual(['second', 'first']);
    expect(await store.unreadCount(1)).toBe(2);
    expect(await store.unreadCount(2)).toBe(1);
  });

  it('marks one entry and then all entries read, only the user own', async () => {
    await store.insertMany([entry(1, 'a1'), entry(1, 'a2'), entry(2, 'b1')]);
    const [first] = (await store.list(1, 1, 10)).items;
    const [other] = (await store.list(2, 1, 10)).items;

    expect(await store.markRead(1, other.id, new Date())).toBe(false);
    expect(await store.markRead(1, first.id, new Date())).toBe(true);
    expect(await store.unreadCount(1)).toBe(1);
    expect(await store.markAllRead(1, new Date())).toBe(1);
    expect(await store.unreadCount(1)).toBe(0);
    expect(await store.unreadCount(2)).toBe(1);
  });

  it('keeps one entry per user and open alert, pins it with the alert state, and resolves it', async () => {
    await source.query(
      `INSERT INTO "operational_alert" ("key", "type", "severity", "status", "requiredPermission", "titleKey", "bodyKey", ` +
        `"minOccurrences", "openAfterMs", "firstSeenAt", "lastSeenAt", "occurrenceCount", "openedAt") ` +
        `VALUES ('k:1', 'k', 'critical', 'open', 'x', 't', 'b', 1, 0, '2026-12-01', '2026-12-02', 9, '2026-12-01')`,
    );
    const alert = (title: string): NewUserNotification => ({ ...entry(1, title), category: 'system_alerts' });
    await store.upsertAlertEntries('k:1', [alert('alert v1')], at('2026-12-01T00:00:00Z'));
    await store.insertMany([entry(1, 'newer message')]);
    await store.markAllRead(1, new Date());

    await store.upsertAlertEntries(
      'k:1',
      [alert('alert v2'), { ...alert('alert for b'), userId: 2 }],
      at('2026-12-02T00:00:00Z'),
    );

    const { items } = await store.list(1, 1, 10);
    expect(items.map((item) => item.title)).toEqual(['alert v2', 'newer message']);
    expect(items[0]).toMatchObject({
      readAt: null,
      alertKey: 'k:1',
      resolvedAt: null,
      alert: { key: 'k:1', occurrenceCount: 9, firstSeenAt: at('2026-12-01T00:00:00Z') },
    });
    expect(await store.unreadCount(1)).toBe(1);

    expect((await store.resolveAlertEntries('k:1', new Date())).sort()).toEqual([1, 2]);
    const resolved = (await store.list(1, 1, 10)).items.find((item) => item.alertKey === 'k:1');
    expect(resolved?.resolvedAt).not.toBeNull();
    expect(resolved?.alert).toBeNull();

    // A recurrence is a new entry.
    await store.upsertAlertEntries('k:1', [alert('alert again')], new Date());
    expect((await store.list(1, 1, 10)).total).toBe(3);
  });

  it('deletes entries older than the cutoff in batches, but keeps those of open alerts', async () => {
    await source.query(
      `INSERT INTO "operational_alert" ("key", "type", "severity", "status", "requiredPermission", "titleKey", "bodyKey", ` +
        `"minOccurrences", "openAfterMs", "firstSeenAt", "lastSeenAt", "occurrenceCount", "openedAt") ` +
        `VALUES ('k:2', 'k', 'critical', 'open', 'x', 't', 'b', 1, 0, '2026-01-01', '2026-01-01', 1, '2026-01-01')`,
    );
    await store.insertMany([entry(1, 'old'), entry(1, 'old too'), entry(2, 'old b')]);
    await store.upsertAlertEntries('k:2', [{ ...entry(1, 'open alert'), category: 'system_alerts' }], new Date());
    // An entry a race left unresolved although its alert is gone is not kept for ever.
    await source.query(
      `INSERT INTO "user_notification" ("userId", "category", "title", "body", "severity", "alertKey") ` +
        `VALUES (1, 'system_alerts', 'orphan', 'b', 'critical', 'k:gone')`,
    );
    await source.query(`UPDATE "user_notification" SET "createdAt" = '2026-01-01', "updatedAt" = '2026-01-01'`);
    await store.insertMany([entry(1, 'fresh')]);

    expect(await store.deleteCreatedBefore(at('2026-06-01T00:00:00Z'), 2)).toBe(2);
    expect(await store.deleteCreatedBefore(at('2026-06-01T00:00:00Z'), 2)).toBe(2);
    expect(await store.deleteCreatedBefore(at('2026-06-01T00:00:00Z'), 2)).toBe(0);
    expect((await store.list(1, 1, 10)).items.map((item) => item.title).sort()).toEqual(['fresh', 'open alert']);
  });

  it('keeps an old entry that changed recently, such as the entry of a long alert that was just resolved', async () => {
    await store.insertMany([entry(1, 'resolved long alert')]);
    await source.query(`UPDATE "user_notification" SET "createdAt" = '2026-01-01', "updatedAt" = '2026-07-01'`);

    expect(await store.deleteCreatedBefore(at('2026-06-01T00:00:00Z'), 10)).toBe(0);
  });

  it('writes no alert entry while the alert is not open, and stores dispatches larger than one statement', async () => {
    await store.upsertAlertEntries('k:none', [{ ...entry(1, 'late'), category: 'system_alerts' }], new Date());
    expect((await store.list(1, 1, 10)).total).toBe(0);

    await store.insertMany(Array.from({ length: 2500 }, (_, index) => entry(1 + (index % 2), `n${index}`)));
    expect(await store.unreadCount(1)).toBe(1250);
  });

  it('deletes a user entries with the user', async () => {
    await store.insertMany([entry(2, 'gone')]);
    await source.query(`DELETE FROM "user" WHERE "id" = 2`);

    expect((await store.list(2, 1, 10)).total).toBe(0);
  });
});
