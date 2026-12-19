/**
 * What the `notification-centre` live topic tells a user's tabs (ATT-1164): their centre or the system alerts they
 * see changed, so the bell, the list and the alert banner fetch again. It carries no content.
 */
export interface NotificationCentreLiveEvent {
  eventType: 'changed';
  /** `alerts` when a system alert opened, was reminded of or resolved. */
  reason: 'entries' | 'alerts';
}
