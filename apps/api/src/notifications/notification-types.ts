export enum NotificationCategory {
  MESSAGES = 'messages',
  MAINTENANCE_REQUESTS = 'maintenance_requests',
  RESOURCE_USAGE_NOTES = 'resource_usage_notes',
  RESOURCE_HEALTH = 'resource_health',
  RESOURCE_TAKEOVER = 'resource_takeover',
  RESOURCE_SESSION_ENDED = 'resource_session_ended',
  RESOURCE_SESSION_ENDING_SOON = 'resource_session_ending_soon',
  PROJECT_INVITATIONS = 'project_invitations',
  ACCESS_CHANGES = 'access_changes',
  NFC_CARDS = 'nfc_cards',
  ACCOUNT_SECURITY = 'account_security',
  /** Persistent operational errors, for the people who can fix them (ATT-1164). */
  SYSTEM_ALERTS = 'system_alerts',
}

/** A core category, or a plugin-declared one namespaced as `plugin.<pluginName>.<id>`. */
export type AnyNotificationCategory = NotificationCategory | `plugin.${string}`;

export enum NotificationChannel {
  EMAIL = 'email',
  PUSH = 'push',
  TOAST = 'toast',
}

export type NotificationChannelPreferences = Record<NotificationChannel, boolean>;
export type NotificationCategoryPreferences = Record<NotificationCategory, NotificationChannelPreferences>;

export const ALL_NOTIFICATION_CATEGORIES = Object.values(NotificationCategory);

export const DEFAULT_PLUGIN_NOTIFICATION_CHANNELS: NotificationChannelPreferences = {
  email: true,
  push: true,
  toast: true,
};

export const DEFAULT_NOTIFICATION_CHANNELS: NotificationCategoryPreferences = {
  [NotificationCategory.MESSAGES]: { email: true, push: true, toast: true },
  [NotificationCategory.MAINTENANCE_REQUESTS]: { email: true, push: true, toast: true },
  [NotificationCategory.RESOURCE_USAGE_NOTES]: { email: true, push: true, toast: true },
  [NotificationCategory.RESOURCE_HEALTH]: { email: true, push: true, toast: true },
  [NotificationCategory.RESOURCE_TAKEOVER]: { email: true, push: true, toast: true },
  [NotificationCategory.RESOURCE_SESSION_ENDED]: { email: true, push: true, toast: true },
  [NotificationCategory.RESOURCE_SESSION_ENDING_SOON]: { email: true, push: true, toast: true },
  [NotificationCategory.PROJECT_INVITATIONS]: { email: true, push: true, toast: true },
  [NotificationCategory.ACCESS_CHANGES]: { email: true, push: true, toast: true },
  [NotificationCategory.NFC_CARDS]: { email: true, push: true, toast: true },
  [NotificationCategory.ACCOUNT_SECURITY]: { email: true, push: true, toast: true },
  [NotificationCategory.SYSTEM_ALERTS]: { email: true, push: true, toast: true },
};

/** How urgent a notification is; `critical` is only used by system alerts. */
export type NotificationSeverity = 'info' | 'warning' | 'critical';
