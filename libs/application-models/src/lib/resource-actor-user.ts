import type { UserSummary } from './user-summary';
import type { NotificationRecipient } from './notification-recipient';
/**
 * A user as resource features show them next to an action (who created, resolved or completed something): the
 * shared user summary, nothing more (ATT-1449).
 */
export type ResourceActorUser = UserSummary;

/** A user a resource notification is addressed to: the recipient the notification dispatcher takes. */
export type ResourceNotificationRecipient = NotificationRecipient;
