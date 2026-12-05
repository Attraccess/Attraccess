/** One logical subscription on the tab's bundled live-update stream. */
export type LiveSubscription =
  | { topic: 'resource'; resourceId: number }
  /** The logs of one flow of a resource. */
  | { topic: 'flow-logs'; resourceId: number; flowId: number }
  | {
      topic: 'billing' | 'messaging' | 'notifications' | 'supervision' | 'mass-introduction';
      resourceId?: never;
      identifier?: never;
    }
  | { topic: `plugin:${string}:${string}`; identifier?: string; resourceId?: never }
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
  if (subscription.topic === 'flow-logs') {
    return `${subscription.topic}:${subscription.resourceId}:${subscription.flowId}`;
  }
  return `${subscription.topic}:${subscription.resourceId ?? ''}`;
}
