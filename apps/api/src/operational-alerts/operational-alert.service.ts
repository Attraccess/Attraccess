import type { NotificationRecipient } from '@attraccess/application-models';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ClusterService } from '../cluster/cluster.service';
import { EMAIL_RECIPIENT_DIRECTORY, type EmailRecipientDirectory } from '../email/email-recipient-directory.port';
import { SystemAlertEmailService } from '../email/system-alert-email.service';
import { MetricsService } from '../metrics/metrics.service';
import { NotificationCentreService } from '../notifications/centre/notification-centre.service';
import { NotificationDispatchService } from '../notifications/notification-dispatch.service';
import { NotificationCategory, NotificationChannel } from '../notifications/notification-types';
import { SettingsService } from '../settings/settings.service';
import { RbacService } from '../users-and-auth/rbac/rbac.service';
import { renderAlertText } from './operational-alert-texts';
import {
  OPERATIONAL_ALERT_STORE,
  type OperationalAlertRecord,
  type OperationalAlertStore,
} from './operational-alert-store.port';
import type { OpenOperationalAlert, OperationalAlertReport, OperationalAlerts } from './operational-alert.types';
import { redactDetail } from './redact-detail';

export const DEFAULT_MIN_OCCURRENCES = 3;
export const DEFAULT_OPEN_AFTER_MS = 10 * 60_000;
/** An open alert reminds its fixers at most this often. */
export const REMINDER_INTERVAL_MS = 24 * 60 * 60_000;
/** A pending alert not reported for this long is forgotten: the failure did not persist. */
export const STALE_PENDING_MS = 24 * 60 * 60_000;
const KEY_PATTERN = /^[a-z0-9_.-]+(:[A-Za-z0-9_.:-]+)?$/;
const MAX_KEY_LENGTH = 200;
/** A link is a path of this app, never an absolute or protocol-relative URL. */
const LINK_PATTERN = /^\/(?![/\\])\S{0,299}$/;
/** How long the banner reuses who can fix a permission's alerts, for users who do not hold the permission. */
const FIXERS_CACHE_MS = 30_000;

/** Who asks for the open alerts: the authenticated user, with what their session or token lets them do. */
export interface AlertViewer {
  id: number;
  locale?: string | null;
  effectivePermissions?: ReadonlySet<string>;
  /** Set for an API token or MCP grant: such a caller sees only alerts of permissions it holds itself. */
  permissionScope?: readonly string[];
}

/** Whether a pending alert has met its threshold: enough reports, and long enough since the first one. */
function isDue(alert: OperationalAlertRecord, now: Date): boolean {
  return (
    alert.occurrenceCount >= alert.minOccurrences && now.getTime() - alert.firstSeenAt.getTime() >= alert.openAfterMs
  );
}

/** The alert type: the part of the key before the first `:`. Metrics are labelled with it, never the key. */
export function alertTypeOf(key: string): string {
  return key.split(':')[0];
}

/**
 * System alerts (ATT-1164): core modules report a persistent operational error under a stable key, and everyone who
 * can fix it is told once it has lasted past its threshold, by email, push, toast, a notification centre entry and a
 * banner, and reminded once a day while it lasts. All state lives in PostgreSQL, so any number of API instances and
 * concurrent reports produce one notification per window. Nothing here throws into a caller.
 */
@Injectable()
export class OperationalAlertService implements OperationalAlerts {
  private readonly logger = new Logger(OperationalAlertService.name);
  private sweeping = false;
  private readonly fixersCache = new Map<string, { until: number; ids: Promise<number[]> }>();
  /** Overridable in tests. */
  clock: () => Date = () => new Date();

  constructor(
    @Inject(OPERATIONAL_ALERT_STORE) private readonly store: OperationalAlertStore,
    private readonly rbac: RbacService,
    private readonly dispatcher: NotificationDispatchService,
    private readonly centre: NotificationCentreService,
    private readonly email: SystemAlertEmailService,
    private readonly settings: SettingsService,
    private readonly metrics: MetricsService,
    @Inject(EMAIL_RECIPIENT_DIRECTORY) private readonly recipients: EmailRecipientDirectory,
    @Optional() private readonly cluster: ClusterService = ClusterService.local(),
  ) {}

  async report(input: OperationalAlertReport): Promise<void> {
    try {
      await this.reportOrThrow(input);
    } catch (error) {
      this.logger.warn(`Failed to report system alert ${input.key}: ${(error as Error).message}`);
    }
  }

  async resolve(key: string): Promise<void> {
    try {
      const resolved = await this.store.resolve(key, this.cluster.instanceId);
      if (resolved) await this.closed(resolved);
    } catch (error) {
      this.logger.warn(`Failed to resolve system alert ${key}: ${(error as Error).message}`);
    }
  }

  /** Closes the alert whatever its scope: what it is about is gone (a deleted server or provider). */
  async resolveEverywhere(key: string): Promise<void> {
    try {
      const removed = await this.store.remove(key);
      if (removed) await this.closed(removed);
    } catch (error) {
      this.logger.warn(`Failed to resolve system alert ${key}: ${(error as Error).message}`);
    }
  }

  /**
   * {@link resolveEverywhere} for every alert of a type, also the pending ones, which would otherwise open on a later
   * sweep: nobody can fix them, their feature is gone.
   */
  async resolveAllOfType(type: string): Promise<void> {
    try {
      for (const removed of await this.store.removeAllOfType(type)) await this.closed(removed);
    } catch (error) {
      this.logger.warn(`Failed to resolve the system alerts of type ${type}: ${(error as Error).message}`);
    }
  }

  /**
   * The open alerts the user can fix, decided now: a user who got the permission since the alert opened sees it,
   * one who lost it no longer does.
   */
  async listOpenForUser(viewer: AlertViewer): Promise<OpenOperationalAlert[]> {
    const open = await this.store.listOpen();
    if (open.length === 0) return [];
    const resolvedLanguage = await this.settings.resolveLanguage(viewer.locale);
    const visible: OpenOperationalAlert[] = [];
    const now = this.clock();
    for (const alert of open) {
      if (!(await this.canSee(viewer, alert.requiredPermission))) continue;
      visible.push({
        key: alert.key,
        type: alert.type,
        severity: alert.severity,
        title: renderAlertText(resolvedLanguage, alert.titleKey, alert.titleParams, alert.firstSeenAt, now),
        body: renderAlertText(resolvedLanguage, alert.bodyKey, alert.bodyParams, alert.firstSeenAt, now),
        link: alert.link,
        detail: alert.detail,
        firstSeenAt: alert.firstSeenAt,
        lastSeenAt: alert.lastSeenAt,
        occurrenceCount: alert.occurrenceCount,
        openedAt: alert.openedAt as Date,
      });
    }
    return visible;
  }

  /**
   * A holder of the permission sees the alert. Without it, a session sees it only as a fallback recipient (an
   * administrator while nobody holds the permission); a token or MCP grant never does, it is limited to its scope.
   */
  private async canSee(viewer: AlertViewer, permission: string): Promise<boolean> {
    if (viewer.effectivePermissions?.has(permission)) return true;
    if (viewer.permissionScope !== undefined) return false;
    return (await this.cachedFixerIds(permission)).includes(viewer.id);
  }

  private cachedFixerIds(permission: string): Promise<number[]> {
    const now = Date.now();
    const cached = this.fixersCache.get(permission);
    if (cached && cached.until > now) return cached.ids;
    const ids = this.rbac.getActiveFixerIds(permission).catch((error) => {
      this.fixersCache.delete(permission);
      throw error;
    });
    this.fixersCache.set(permission, { until: now + FIXERS_CACHE_MS, ids });
    return ids;
  }

  /**
   * Once a minute on every instance: drops instances whose heartbeat lapsed from instance-scoped alerts (closing
   * those none keeps open), sends due reminders, forgets stale pending alerts and refreshes the gauge. Every step is
   * a conditional statement, so instances running it at once do each transition once.
   */
  @Interval(60_000)
  async sweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const live = await this.cluster.instances.live();
      for (const closed of await this.store.pruneInstances(live)) await this.closed(closed);
      const now = this.clock();
      // A pending alert that met its threshold opens even when no report follows (sessions in backoff, idle users).
      for (const opened of await this.store.openDuePending(now)) await this.opened(opened);
      for (const alert of await this.store.listOpen()) {
        if (alert.lastNotifiedAt && now.getTime() - alert.lastNotifiedAt.getTime() < REMINDER_INTERVAL_MS) continue;
        const claimed = await this.store.claimNotification(alert.key, now, REMINDER_INTERVAL_MS);
        if (claimed) await this.notify(claimed);
      }
      await this.store.deletePendingSeenBefore(new Date(now.getTime() - STALE_PENDING_MS));
      await this.refreshGauge();
    } catch (error) {
      this.logger.warn(`System alert sweep failed: ${(error as Error).message}`);
    } finally {
      this.sweeping = false;
    }
  }

  private async reportOrThrow(input: OperationalAlertReport): Promise<void> {
    if (input.key.length > MAX_KEY_LENGTH || !KEY_PATTERN.test(input.key)) {
      throw new Error('invalid alert key');
    }
    if (input.link !== undefined && !LINK_PATTERN.test(input.link)) {
      throw new Error('invalid alert link: it must be a path of this app');
    }
    const scope = input.scope ?? 'global';
    const now = this.clock();
    const row = await this.store.recordOccurrence(
      {
        key: input.key,
        type: alertTypeOf(input.key),
        severity: input.severity,
        scope,
        requiredPermission: input.requiredPermission,
        titleKey: input.title.key,
        titleParams: input.title.params ?? {},
        bodyKey: input.body.key,
        bodyParams: input.body.params ?? {},
        link: input.link ?? null,
        detail: redactDetail(input.detail),
        minOccurrences: Math.max(1, input.minOccurrences ?? DEFAULT_MIN_OCCURRENCES),
        openAfterMs: Math.max(0, input.openAfterMs ?? DEFAULT_OPEN_AFTER_MS),
        withoutEmail: input.withoutEmail === true,
        instanceId: scope === 'instance' ? this.cluster.instanceId : null,
        failingSince: input.failingSince && input.failingSince < now ? input.failingSince : now,
      },
      now,
    );
    // The row this report returned tells whether a transition can be due; only then is it attempted (atomically).
    if (row.status === 'pending') {
      if (!isDue(row, now)) return;
      const opened = await this.store.openIfDue(input.key, now);
      if (!opened) return;
      await this.opened(opened);
    } else if (row.lastNotifiedAt && now.getTime() - row.lastNotifiedAt.getTime() < REMINDER_INTERVAL_MS) {
      return;
    }
    const claimed = await this.store.claimNotification(input.key, now, REMINDER_INTERVAL_MS);
    if (claimed) await this.notify(claimed);
  }

  private async opened(alert: OperationalAlertRecord): Promise<void> {
    this.metrics.operationalAlertsTotal.inc({ type: alert.type, event: 'opened' });
    this.logger.warn(`System alert ${alert.key} opened after ${alert.occurrenceCount} reports`);
    await this.refreshGauge();
  }

  /** Sends the alert (first time or reminder) to everyone who can fix it now. Failures are logged. */
  private async notify(alert: OperationalAlertRecord): Promise<void> {
    try {
      const recipientIds = await this.rbac.getActiveFixerIds(alert.requiredPermission);
      const recipients = (
        await Promise.all(recipientIds.map((id) => this.recipients.findById(id).catch(() => null)))
      ).filter((recipient): recipient is NotificationRecipient => recipient !== null);
      const now = this.clock();
      await this.dispatcher.dispatch({
        category: NotificationCategory.SYSTEM_ALERTS,
        recipients,
        channels: alert.withoutEmail
          ? [NotificationChannel.PUSH, NotificationChannel.TOAST]
          : [NotificationChannel.EMAIL, NotificationChannel.PUSH, NotificationChannel.TOAST],
        title: (recipient) =>
          renderAlertText(recipient.locale, alert.titleKey, alert.titleParams, alert.firstSeenAt, now),
        body: (recipient) => renderAlertText(recipient.locale, alert.bodyKey, alert.bodyParams, alert.firstSeenAt, now),
        url: alert.link ?? undefined,
        severity: alert.severity,
        dedupeKey: alert.key,
        alertKey: alert.key,
        sendEmail: alert.withoutEmail
          ? undefined
          : (recipient, language) =>
              this.email.send(recipient, {
                title: renderAlertText(language, alert.titleKey, alert.titleParams, alert.firstSeenAt, now),
                body: renderAlertText(language, alert.bodyKey, alert.bodyParams, alert.firstSeenAt, now),
                detail: alert.detail,
                link: alert.link,
                firstSeenAt: alert.firstSeenAt,
                occurrenceCount: alert.occurrenceCount,
              }),
      });
      this.metrics.operationalAlertsTotal.inc({ type: alert.type, event: 'notified' });
      this.logger.warn(
        `System alert ${alert.key} ${alert.notificationCount > 1 ? 'reminder' : 'notification'} sent to ${recipients.length} users`,
      );
    } catch (error) {
      this.logger.error(`Failed to notify system alert ${alert.key}: ${(error as Error).message}`);
    }
  }

  /** A deleted alert: an open one disappears from banners and its centre entries show it resolved. */
  private async closed(alert: OperationalAlertRecord): Promise<void> {
    if (alert.status !== 'open') return;
    this.metrics.operationalAlertsTotal.inc({ type: alert.type, event: 'resolved' });
    this.logger.log(`System alert ${alert.key} resolved`);
    const fixers = await this.rbac.getActiveFixerIds(alert.requiredPermission).catch(() => []);
    await this.centre.resolveAlert(alert.key, fixers);
    await this.refreshGauge();
  }

  private async refreshGauge(): Promise<void> {
    try {
      const counts = await this.store.countOpenByType();
      this.metrics.operationalAlertsOpen.reset();
      for (const [type, count] of Object.entries(counts)) this.metrics.operationalAlertsOpen.set({ type }, count);
    } catch (error) {
      this.logger.debug(`Failed to refresh the open system alert gauge: ${(error as Error).message}`);
    }
  }
}
