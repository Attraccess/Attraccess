import type { NotificationSeverity } from '../notification-types';

/** Persistence of the notification centre (ATT-1164): every notification each user received. */
export const USER_NOTIFICATION_STORE = Symbol.for('attraccess.notifications.user-notification-store');

export interface NewUserNotification {
  userId: number;
  category: string;
  title: string;
  body: string;
  url: string | null;
  severity: NotificationSeverity;
}

/** The state of the system alert an entry belongs to, while the alert is open. */
export interface UserNotificationAlertState {
  key: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  occurrenceCount: number;
}

export interface UserNotificationRecord extends NewUserNotification {
  id: number;
  createdAt: Date;
  updatedAt: Date;
  readAt: Date | null;
  alertKey: string | null;
  resolvedAt: Date | null;
  /** Set for the entry of an open system alert. */
  alert: UserNotificationAlertState | null;
}

export interface UserNotificationStore {
  /** Stores the entries in one statement. */
  insertMany(entries: NewUserNotification[]): Promise<void>;
  /**
   * The entries of an open system alert: one per user, created or (reminder) updated and marked unread again.
   */
  upsertAlertEntries(alertKey: string, entries: NewUserNotification[], now: Date): Promise<void>;
  /** Marks the open entries of the alert resolved and returns the users they belong to. */
  resolveAlertEntries(alertKey: string, now: Date): Promise<number[]>;
  /** The user's entries: those of open alerts first, then newest first. */
  list(userId: number, page: number, limit: number): Promise<{ items: UserNotificationRecord[]; total: number }>;
  unreadCount(userId: number): Promise<number>;
  /** False when the user has no such entry. */
  markRead(userId: number, id: number, now: Date): Promise<boolean>;
  markAllRead(userId: number, now: Date): Promise<number>;
  /** Deletes up to `batch` entries created before `cutoff`, except those of open alerts. Returns how many. */
  deleteCreatedBefore(cutoff: Date, batch: number): Promise<number>;
}
