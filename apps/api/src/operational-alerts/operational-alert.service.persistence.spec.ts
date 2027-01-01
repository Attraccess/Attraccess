import type { NotificationRecipient } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import type { ClusterService } from '../cluster/cluster.service';
import { TypeOrmUserNotificationStore } from '../database/adapters/notifications/typeorm-user-notification.store';
import { TypeOrmOperationalAlertStore } from '../database/adapters/operational-alerts/typeorm-operational-alert.store';
import type { EmailService } from '../email/email.service';
import type { SecurityNoticeEmailService } from '../email/security-notice-email.service';
import type { SessionEndingSoonEmailService } from '../email/session-ending-soon-email.service';
import type { SystemAlertEmailService } from '../email/system-alert-email.service';
import type { MetricsService } from '../metrics/metrics.service';
import type { NotificationCentreLiveTopicsProvider } from '../notifications/centre/notification-centre-live-topics.provider';
import { NotificationCentreService } from '../notifications/centre/notification-centre.service';
import { NotificationDispatchService } from '../notifications/notification-dispatch.service';
import type { NotificationLiveService } from '../notifications/notification-live.service';
import type { NotificationPreferenceService } from '../notifications/notification-preference.service';
import type { PushService } from '../push/push.service';
import type { SettingsService } from '../settings/settings.service';
import {
  closeTestDataSource,
  createTestDataSource,
  createTestDatabaseLocation,
  type TestDatabaseLocation,
} from '../test-utils/test-database';
import type { RbacService } from '../users-and-auth/rbac/rbac.service';
import { OperationalAlertService, REMINDER_INTERVAL_MS } from './operational-alert.service';
import type { OperationalAlertReport } from './operational-alert.types';

jest.setTimeout(120_000);

const MINUTE = 60_000;
const SSO_KEY = 'sso.oidc.resync_failed:provider:12';
const FIXERS = [101, 102];
const OUTSIDER = 103;

const ssoReport = (detail?: string): OperationalAlertReport => ({
  key: SSO_KEY,
  severity: 'warning',
  title: { key: 'sso.oidc.resync_failed.title', params: { provider: 'Keycloak' } },
  body: { key: 'sso.oidc.resync_failed.body', params: { provider: 'Keycloak' } },
  requiredPermission: 'system.sso.manage',
  link: '/settings/sso/providers/12',
  detail,
});

/**
 * One API instance: its own connection to the shared database, its own notification channels (spies) and its own
 * cluster identity. Everything between the alert service and the database is real.
 */
function instance(source: DataSource, instanceId: string, clock: { now: number }, live: { ids: string[] }) {
  const push = { sendToUser: jest.fn().mockResolvedValue(undefined) };
  const toast = { isUserPresent: jest.fn().mockReturnValue(true), emitToUser: jest.fn() };
  const email = { send: jest.fn().mockResolvedValue(undefined) };
  const preferences = { isChannelEnabled: jest.fn().mockResolvedValue(true) };
  const settings = { resolveLanguage: async (locale?: string | null) => (locale === 'de' ? 'de' : 'en') };
  const directory = {
    findById: async (id: number): Promise<NotificationRecipient> =>
      ({
        id,
        username: `u${id}`,
        email: `u${id}@example.test`,
        locale: id === 102 ? 'de' : 'en',
      }) as NotificationRecipient,
  };
  const centreLive = { emit: jest.fn() };
  const centre = new NotificationCentreService(
    new TypeOrmUserNotificationStore(source),
    centreLive as unknown as NotificationCentreLiveTopicsProvider,
  );
  centre.clock = () => new Date(clock.now);
  const dispatcher = new NotificationDispatchService(
    preferences as unknown as NotificationPreferenceService,
    push as unknown as PushService,
    toast as unknown as NotificationLiveService,
    {} as EmailService,
    {} as SessionEndingSoonEmailService,
    {} as SecurityNoticeEmailService,
    settings as unknown as SettingsService,
    directory,
    centre,
  );
  const rbac = { getActiveFixerIds: jest.fn(async () => FIXERS) };
  const metrics = {
    operationalAlertsTotal: { inc: jest.fn() },
    operationalAlertsOpen: { reset: jest.fn(), set: jest.fn() },
  };
  const cluster = { instanceId, instances: { live: async () => live.ids } };
  const service = new OperationalAlertService(
    new TypeOrmOperationalAlertStore(source),
    rbac as unknown as RbacService,
    dispatcher,
    centre,
    email as unknown as SystemAlertEmailService,
    settings as unknown as SettingsService,
    metrics as unknown as MetricsService,
    directory,
    cluster as unknown as ClusterService,
  );
  service.clock = () => new Date(clock.now);
  return { service, push, toast, email, centreLive, metrics };
}

describe('OperationalAlertService on real PostgreSQL (ATT-1164)', () => {
  let database: TestDatabaseLocation;
  let sources: DataSource[];
  let clock: { now: number };
  let live: { ids: string[] };
  let a: ReturnType<typeof instance>;
  let b: ReturnType<typeof instance>;

  const query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) =>
    sources[0].query(sql, params) as Promise<T[]>;
  const alertRow = async () => (await query(`SELECT * FROM "operational_alert" WHERE "key" = $1`, [SSO_KEY]))[0];
  const centreRows = () =>
    query<{ userId: number; title: string; body: string; readAt: Date | null; resolvedAt: Date | null }>(
      `SELECT * FROM "user_notification" WHERE "alertKey" = $1 ORDER BY "userId", "id"`,
      [SSO_KEY],
    );
  const sent = (...instances: Array<ReturnType<typeof instance>>) => ({
    emails: instances.reduce((sum, i) => sum + i.email.send.mock.calls.length, 0),
    pushes: instances.reduce((sum, i) => sum + i.push.sendToUser.mock.calls.length, 0),
    toasts: instances.reduce((sum, i) => sum + i.toast.emitToUser.mock.calls.length, 0),
  });
  const advance = (ms: number) => {
    clock.now += ms;
  };

  beforeEach(async () => {
    database = await createTestDatabaseLocation();
    sources = [
      await createTestDataSource({ location: database.location }),
      await createTestDataSource({ location: database.location }),
    ];
    await sources[0].query(
      `INSERT INTO "user" ("id", "username", "email") VALUES (101, 'a', 'a@example.test'), (102, 'b', 'b@example.test'), (103, 'c', 'c@example.test')`,
    );
    clock = { now: Date.parse('2026-12-19T08:00:00Z') };
    live = { ids: ['api-a', 'api-b'] };
    a = instance(sources[0], 'api-a', clock, live);
    b = instance(sources[1], 'api-b', clock, live);
  });

  afterEach(async () => {
    for (const source of sources ?? []) await closeTestDataSource(source);
    await database?.remove();
  });

  it('keeps a failure pending, invisible and silent until it lasted past both thresholds', async () => {
    await a.service.report(ssoReport());
    advance(MINUTE);
    await b.service.report(ssoReport());
    advance(MINUTE);
    await a.service.report(ssoReport());

    expect((await alertRow()).status).toBe('pending');
    expect(await a.service.listOpenForUser({ id: FIXERS[0], locale: 'en' })).toEqual([]);
    expect(sent(a, b)).toEqual({ emails: 0, pushes: 0, toasts: 0 });

    advance(8 * MINUTE);
    await b.service.report(ssoReport());

    expect((await alertRow()).status).toBe('open');
    expect(sent(a, b)).toEqual({ emails: 2, pushes: 2, toasts: 2 });
  });

  it('sends exactly one notification per window for 60 concurrent reports from two instances, then a reminder that updates the centre entry', async () => {
    await a.service.report(ssoReport());
    advance(11 * MINUTE);

    await Promise.all(Array.from({ length: 60 }, (_, i) => (i % 2 ? a : b).service.report(ssoReport())));

    expect(sent(a, b)).toEqual({ emails: 2, pushes: 2, toasts: 2 });
    expect(await centreRows()).toHaveLength(2);
    const row = await alertRow();
    expect(row).toMatchObject({ status: 'open', occurrenceCount: 61, notificationCount: 1 });

    // Within the window: more failures, nothing new.
    advance(23 * 60 * MINUTE);
    await Promise.all([a.service.report(ssoReport()), b.service.report(ssoReport()), a.service.sweep()]);
    expect(sent(a, b)).toEqual({ emails: 2, pushes: 2, toasts: 2 });

    // A fixer reads the entry; after 24 h the reminder goes out once and marks it unread again.
    await sources[0].query(`UPDATE "user_notification" SET "readAt" = now() WHERE "alertKey" = $1`, [SSO_KEY]);
    advance(REMINDER_INTERVAL_MS - 23 * 60 * MINUTE);
    await Promise.all([a.service.sweep(), b.service.sweep(), a.service.report(ssoReport())]);

    expect(sent(a, b)).toEqual({ emails: 4, pushes: 4, toasts: 4 });
    const entries = await centreRows();
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.readAt === null && entry.resolvedAt === null)).toBe(true);
    expect(entries.find((entry) => entry.userId === 102)?.title).toBe('SSO-Rechteabgleich mit Keycloak schlägt fehl');
    expect(entries.find((entry) => entry.userId === 101)?.body).toContain('for 1 day');
  });

  it('counts the duration from when the failure began for a consumer that reports late', async () => {
    await a.service.report({
      ...ssoReport(),
      minOccurrences: 1,
      openAfterMs: 0,
      failingSince: new Date(clock.now - 5 * MINUTE),
    });

    expect(new Date((await alertRow()).firstSeenAt as string).getTime()).toBe(clock.now - 5 * MINUTE);
    const [visible] = await a.service.listOpenForUser({ id: FIXERS[0], locale: 'en' });
    expect(visible.body).toContain('5 minutes');
  });

  it('shows an open alert only to the people who can fix it, in their language', async () => {
    await a.service.report({ ...ssoReport(), minOccurrences: 1, openAfterMs: 0 });

    const [visible] = await a.service.listOpenForUser({ id: 102, locale: 'de' });
    expect(visible).toMatchObject({
      key: SSO_KEY,
      type: 'sso.oidc.resync_failed',
      severity: 'warning',
      title: 'SSO-Rechteabgleich mit Keycloak schlägt fehl',
      link: '/settings/sso/providers/12',
      occurrenceCount: 1,
    });
    expect(await a.service.listOpenForUser({ id: OUTSIDER, locale: 'en' })).toEqual([]);
  });

  it('resolving closes the alert without email or push, marks the entries resolved and re-arms the key', async () => {
    await a.service.report({ ...ssoReport(), minOccurrences: 1, openAfterMs: 0 });
    const before = sent(a, b);

    await b.service.resolve(SSO_KEY);

    expect(await alertRow()).toBeUndefined();
    expect(await a.service.listOpenForUser({ id: FIXERS[0], locale: 'en' })).toEqual([]);
    expect((await centreRows()).every((entry) => entry.resolvedAt !== null)).toBe(true);
    expect(sent(a, b)).toEqual(before);
    expect(b.centreLive.emit).toHaveBeenCalledWith(expect.arrayContaining(FIXERS), {
      eventType: 'changed',
      reason: 'alerts',
    });
    expect(b.metrics.operationalAlertsTotal.inc).toHaveBeenCalledWith({
      type: 'sso.oidc.resync_failed',
      event: 'resolved',
    });

    // A recurrence starts over and notifies again, with a new centre entry.
    await a.service.report(ssoReport());
    expect(await alertRow()).toMatchObject({ status: 'pending', occurrenceCount: 1 });
    await a.service.report({ ...ssoReport(), minOccurrences: 1, openAfterMs: 0 });
    expect(sent(a, b).emails).toBe(before.emails + 2);
    expect(await centreRows()).toHaveLength(4);
  });

  it('keeps an instance-scoped alert open until every live instance resolved it, and drops a dead instance', async () => {
    const mqtt: OperationalAlertReport = {
      key: 'mqtt.server.unreachable:server:3',
      severity: 'critical',
      title: { key: 'mqtt.server.unreachable.title', params: { server: 'Broker' } },
      body: { key: 'mqtt.server.unreachable.body', params: { server: 'Broker' } },
      requiredPermission: 'resources.update',
      minOccurrences: 1,
      openAfterMs: 0,
      scope: 'instance',
    };
    const open = async () => (await a.service.listOpenForUser({ id: FIXERS[0], locale: 'en' })).length;

    await a.service.report(mqtt);
    await b.service.report(mqtt);
    expect(sent(a, b).emails).toBe(2);

    await a.service.resolve(mqtt.key);
    expect(await open()).toBe(1);
    await b.service.resolve(mqtt.key);
    expect(await open()).toBe(0);

    await a.service.report(mqtt);
    await b.service.report(mqtt);
    expect(await open()).toBe(1);
    // Instance b's heartbeat lapses: it cannot keep the alert open.
    live.ids = ['api-a'];
    await a.service.resolve(mqtt.key);
    expect(await open()).toBe(1);
    await a.service.sweep();
    expect(await open()).toBe(0);
  });

  it('leaves email out for an alert about email', async () => {
    await a.service.report({ ...ssoReport(), minOccurrences: 1, openAfterMs: 0, withoutEmail: true });

    expect(sent(a, b)).toEqual({ emails: 0, pushes: 2, toasts: 2 });
  });

  it('never lets a secret of the detail reach the database, the banner, the email, push, toast or centre', async () => {
    const secrets = ['abc.def-ghi', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln', 's3cr3t', 'hunter2', 'raw-leak'];
    await a.service.report({
      ...ssoReport(
        `HTTP 401 (invalid_client) Bearer abc.def-ghi eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln client_secret=s3cr3t password: hunter2 {"error":"raw-leak"}`,
      ),
      minOccurrences: 1,
      openAfterMs: 0,
    });

    const payloads = JSON.stringify([
      await query(`SELECT * FROM "operational_alert"`),
      await query(`SELECT * FROM "user_notification"`),
      await a.service.listOpenForUser({ id: FIXERS[0], locale: 'en' }),
      a.email.send.mock.calls,
      a.push.sendToUser.mock.calls,
      a.toast.emitToUser.mock.calls,
    ]);
    for (const secret of secrets) expect(payloads).not.toContain(secret);
    expect((await alertRow()).detail).toContain('HTTP 401 (invalid_client)');
    expect(a.email.send).toHaveBeenCalledWith(
      expect.objectContaining({ id: 101 }),
      expect.objectContaining({
        detail: expect.stringContaining('invalid_client'),
        link: '/settings/sso/providers/12',
      }),
    );
  });

  it('does not open with too few reports, and a resolve in between starts the count over', async () => {
    await a.service.report(ssoReport());
    advance(11 * MINUTE);
    await b.service.report(ssoReport());
    expect(await alertRow()).toMatchObject({ status: 'pending', occurrenceCount: 2 });

    await a.service.resolve(SSO_KEY);
    await a.service.report(ssoReport());
    advance(11 * MINUTE);
    await a.service.sweep();
    expect(await alertRow()).toMatchObject({ status: 'pending', occurrenceCount: 1 });
    expect(sent(a, b)).toEqual({ emails: 0, pushes: 0, toasts: 0 });
  });

  it('opens a pending alert that met its thresholds on the sweep, without another report', async () => {
    await a.service.report(ssoReport());
    advance(6 * MINUTE);
    await b.service.report(ssoReport());
    await a.service.report(ssoReport());
    advance(5 * MINUTE);

    await Promise.all([a.service.sweep(), b.service.sweep()]);

    expect((await alertRow()).status).toBe('open');
    expect(sent(a, b)).toEqual({ emails: 2, pushes: 2, toasts: 2 });
    expect(
      a.metrics.operationalAlertsTotal.inc.mock.calls.concat(b.metrics.operationalAlertsTotal.inc.mock.calls),
    ).toEqual(
      expect.arrayContaining([
        [{ type: 'sso.oidc.resync_failed', event: 'opened' }],
        [{ type: 'sso.oidc.resync_failed', event: 'notified' }],
      ]),
    );
  });

  it('does not open on the sweep for a short burst of reports, however long ago', async () => {
    for (let i = 0; i < 3; i += 1) await a.service.report(ssoReport());
    advance(11 * MINUTE);

    await a.service.sweep();

    expect((await alertRow()).status).toBe('pending');
    expect(sent(a, b)).toEqual({ emails: 0, pushes: 0, toasts: 0 });
  });

  it('forgets a pending alert nobody reported for a day', async () => {
    await a.service.report(ssoReport());
    advance(REMINDER_INTERVAL_MS + MINUTE);
    await a.service.sweep();
    expect(await alertRow()).toBeUndefined();
  });

  it('closes an alert everywhere when what it is about is gone, whatever instance still fails', async () => {
    const mqtt: OperationalAlertReport = {
      key: 'mqtt.server.unreachable:server:4',
      severity: 'critical',
      title: { key: 'mqtt.server.unreachable.title', params: { server: 'Broker' } },
      body: { key: 'mqtt.server.unreachable.body', params: { server: 'Broker' } },
      requiredPermission: 'resources.update',
      minOccurrences: 1,
      openAfterMs: 0,
      scope: 'instance',
    };
    await a.service.report(mqtt);
    await b.service.report(mqtt);

    await a.service.resolveEverywhere(mqtt.key);

    expect(await query(`SELECT * FROM "operational_alert" WHERE "key" = $1`, [mqtt.key])).toEqual([]);
    const entries = await query<{ resolvedAt: Date | null }>(
      `SELECT * FROM "user_notification" WHERE "alertKey" = $1`,
      [mqtt.key],
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((entry) => entry.resolvedAt !== null)).toBe(true);
  });

  it('closes every alert of a type when its feature is gone, and lets none that is still pending open later', async () => {
    const now = { minOccurrences: 1, openAfterMs: 0 };
    const other = { ...ssoReport(), ...now, key: 'smtp.delivery.failed' };
    await a.service.report({ ...ssoReport(), ...now });
    await a.service.report({ ...ssoReport(), ...now, key: 'sso.oidc.resync_failed:provider:13' });
    await a.service.report(other);
    const pending = { ...ssoReport(), key: 'sso.oidc.resync_failed:provider:14' };
    await a.service.report(pending);
    advance(6 * MINUTE);
    await a.service.report(pending);
    await a.service.report(pending);

    await Promise.all([
      a.service.resolveAllOfType('sso.oidc.resync_failed'),
      b.service.resolveAllOfType('sso.oidc.resync_failed'),
    ]);
    advance(5 * MINUTE);
    await a.service.sweep();

    expect(await query(`SELECT "key" FROM "operational_alert"`)).toEqual([{ key: other.key }]);
    expect((await centreRows()).every((entry) => entry.resolvedAt !== null)).toBe(true);
    const resolved = [a, b].flatMap((node) =>
      node.metrics.operationalAlertsTotal.inc.mock.calls.filter(([labels]) => labels.event === 'resolved'),
    );
    expect(resolved).toHaveLength(2);
  });

  it('stores no centre entry for an alert resolved before its notification is written', async () => {
    const centre = new NotificationCentreService(new TypeOrmUserNotificationStore(sources[0]), {
      emit: jest.fn(),
    } as unknown as NotificationCentreLiveTopicsProvider);
    await centre.recordAlert(SSO_KEY, [
      { userId: 101, category: 'system_alerts', title: 'T', body: 'B', url: '/settings/sso', severity: 'warning' },
    ]);
    expect(await centreRows()).toEqual([]);
  });

  it('shows a token or MCP grant only the alerts of permissions in its own scope', async () => {
    await a.service.report({ ...ssoReport(), minOccurrences: 1, openAfterMs: 0 });

    expect(
      await a.service.listOpenForUser({
        id: FIXERS[0],
        locale: 'en',
        effectivePermissions: new Set(['resources.read']),
        permissionScope: ['resources.read'],
      }),
    ).toEqual([]);
    expect(
      await a.service.listOpenForUser({
        id: OUTSIDER,
        locale: 'en',
        effectivePermissions: new Set(['system.sso.manage']),
        permissionScope: ['system.sso.manage'],
      }),
    ).toHaveLength(1);
  });

  it('refuses a link that is not a path of the app', async () => {
    for (const link of ['https://evil.example/fix', '//evil.example/fix', 'settings/sso']) {
      await a.service.report({ ...ssoReport(), link, minOccurrences: 1, openAfterMs: 0 });
    }
    expect(await alertRow()).toBeUndefined();
  });

  it('never throws into the caller when the database fails', async () => {
    await sources[0].query(`ALTER TABLE "operational_alert" RENAME TO "operational_alert_gone"`);

    await expect(a.service.report(ssoReport())).resolves.toBeUndefined();
    await expect(a.service.resolve(SSO_KEY)).resolves.toBeUndefined();
    await expect(a.service.sweep()).resolves.toBeUndefined();
  });
});
