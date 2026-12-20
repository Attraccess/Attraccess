/** One logical subscription on the tab's bundled live-update stream. */
export type LiveSubscription =
  | { topic: 'resource'; resourceId: number }
  /** The logs of all flows of a resource. */
  | { topic: 'flow-logs'; resourceId: number }
  | {
      topic:
        | 'billing'
        | 'messaging'
        | 'notifications'
        | 'notification-centre'
        | 'supervision'
        | 'mass-introduction'
        | 'resources-status'
        | 'release-denied';
      resourceId?: never;
      identifier?: never;
    }
  | { topic: `plugin:${string}:${string}`; identifier?: string; resourceId?: never }
  /** The values, health and events of one device, while its page is open. */
  | { topic: 'device'; provider: string; deviceId: string; resourceId?: never; identifier?: never }
  | { topic: 'mqtt-messages'; mqttServerId: number; filter: string; resourceId?: never; identifier?: never };

export type LiveTopic = LiveSubscription['topic'];
/** A valid same-user credential can recover by opening a new connection. */
export const LIVE_UPDATES_SESSION_CHANGED = 'LIVE_UPDATES_SESSION_CHANGED';
export type LiveEnvelope<T = unknown> = LiveSubscription & { eventType: string; payload: T };
export type LivePacket =
  | { type: 'event'; event: LiveEnvelope }
  | { type: 'ready' | 'heartbeat' }
  | { type: 'rejected'; subscription: unknown; reason: string };

export function liveSubscriptionKey(subscription: LiveSubscription): string {
  if (subscription.topic.startsWith('plugin:')) {
    return JSON.stringify([subscription.topic, 'identifier' in subscription ? (subscription.identifier ?? '') : '']);
  }
  if (subscription.topic === 'mqtt-messages') {
    return JSON.stringify([subscription.topic, subscription.mqttServerId, subscription.filter]);
  }
  if (subscription.topic === 'device')
    return JSON.stringify([subscription.topic, subscription.provider, subscription.deviceId]);
  return `${subscription.topic}:${subscription.resourceId ?? ''}`;
}
