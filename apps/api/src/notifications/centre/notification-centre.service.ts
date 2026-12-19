import { Inject, Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { NotificationSeverity } from '../notification-types';
import { NotificationCentreLiveTopicsProvider } from './notification-centre-live-topics.provider';
import {
  USER_NOTIFICATION_STORE,
  type NewUserNotification,
  type UserNotificationRecord,
  type UserNotificationStore,
} from './user-notification-store.port';

/** Entries older than this are deleted; those of open system alerts stay. */
export const NOTIFICATION_RETENTION_DAYS = 90;
const RETENTION_BATCH = 1000;
const MAX_TITLE_LENGTH = 500;
const MAX_CATEGORY_LENGTH = 150;
const MAX_URL_LENGTH = 500;
const SEVERITIES: ReadonlySet<string> = new Set<NotificationSeverity>(['info', 'warning', 'critical']);

/**
 * An entry as it fits the table: an over-long title or category is cut, a link is kept only when it is a path of this
 * app (an absolute or protocol-relative URL from a plugin is dropped), an unknown severity becomes `info`. One bad
 * notification must not lose the entries of every recipient of its dispatch.
 */
export function storableEntry(entry: NewUserNotification): NewUserNotification {
  const url = entry.url && /^\/(?![/\\])/.test(entry.url) && entry.url.length <= MAX_URL_LENGTH ? entry.url : null;
  return {
    ...entry,
    category: entry.category.slice(0, MAX_CATEGORY_LENGTH),
    title: entry.title.length > MAX_TITLE_LENGTH ? `${entry.title.slice(0, MAX_TITLE_LENGTH - 1)}…` : entry.title,
    url,
    severity: SEVERITIES.has(entry.severity) ? entry.severity : 'info',
  };
}

/**
 * The notification centre (ATT-1164): a stored record of every notification a user received, whatever their channel
 * preferences. Writing to it never fails the notification itself.
 */
@Injectable()
export class NotificationCentreService {
  private readonly logger = new Logger(NotificationCentreService.name);
  private cleaning = false;
  /** Overridable in tests. */
  clock: () => Date = () => new Date();

  constructor(
    @Inject(USER_NOTIFICATION_STORE) private readonly store: UserNotificationStore,
    private readonly live: NotificationCentreLiveTopicsProvider,
  ) {}

  /** Stores one entry per notification and tells the users' tabs. Never throws. */
  async record(entries: NewUserNotification[]): Promise<void> {
    if (entries.length === 0) return;
    try {
      await this.store.insertMany(entries.map(storableEntry));
      this.live.emit(
        entries.map((entry) => entry.userId),
        { eventType: 'changed', reason: 'entries' },
      );
    } catch (error) {
      this.logger.error(`Failed to store ${entries.length} notification centre entries: ${(error as Error).message}`);
    }
  }

  /** Creates or refreshes (unread again) each user's entry of an open system alert. Never throws. */
  async recordAlert(alertKey: string, entries: NewUserNotification[]): Promise<void> {
    if (entries.length === 0) return;
    try {
      await this.store.upsertAlertEntries(alertKey, entries.map(storableEntry), this.clock());
      this.live.emit(
        entries.map((entry) => entry.userId),
        { eventType: 'changed', reason: 'alerts' },
      );
    } catch (error) {
      this.logger.error(
        `Failed to store the notification centre entries of a system alert: ${(error as Error).message}`,
      );
    }
  }

  /** Marks the entries of a resolved alert resolved and tells their users and `alsoNotify` (banner). Never throws. */
  async resolveAlert(alertKey: string, alsoNotify: number[] = []): Promise<void> {
    let userIds: number[] = [];
    try {
      userIds = await this.store.resolveAlertEntries(alertKey, this.clock());
    } catch (error) {
      this.logger.error(
        `Failed to mark the notification centre entries of a system alert resolved: ${(error as Error).message}`,
      );
    }
    this.live.emit([...userIds, ...alsoNotify], { eventType: 'changed', reason: 'alerts' });
  }

  list(userId: number, page: number, limit: number): Promise<{ items: UserNotificationRecord[]; total: number }> {
    return this.store.list(userId, page, limit);
  }

  unreadCount(userId: number): Promise<number> {
    return this.store.unreadCount(userId);
  }

  async markRead(userId: number, id: number): Promise<boolean> {
    const changed = await this.store.markRead(userId, id, this.clock());
    if (changed) this.live.emit([userId], { eventType: 'changed', reason: 'entries' });
    return changed;
  }

  async markAllRead(userId: number): Promise<void> {
    await this.store.markAllRead(userId, this.clock());
    this.live.emit([userId], { eventType: 'changed', reason: 'entries' });
  }

  /**
   * Deletes entries older than the retention, in batches. Every instance runs it; the delete is idempotent, so two
   * instances at once only share the work.
   */
  @Interval(60 * 60 * 1000)
  async deleteExpired(): Promise<number> {
    if (this.cleaning) return 0;
    this.cleaning = true;
    let total = 0;
    try {
      const cutoff = new Date(this.clock().getTime() - NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
      for (;;) {
        const count = await this.store.deleteCreatedBefore(cutoff, RETENTION_BATCH);
        total += count;
        if (count < RETENTION_BATCH) break;
      }
      if (total > 0)
        this.logger.log(`Deleted ${total} notification centre entries older than ${NOTIFICATION_RETENTION_DAYS} days`);
    } catch (error) {
      this.logger.warn(`Notification centre retention failed: ${(error as Error).message}`);
    } finally {
      this.cleaning = false;
    }
    return total;
  }
}
