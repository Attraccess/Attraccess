// How long the plugin waits for things. A token of its own so that tests do not have to.
export interface Timings {
  /** After a connection, how long Zigbee2MQTT may stay silent before that is reported. */
  answerMs: number;
  /** After Zigbee2MQTT came up, how long its cached values still arrive: they are no news. */
  settleMs: number;
  requestMs: number;
  /** A failed subscription is tried again after this, then twice as long, up to ten times as long. */
  retryMs: number;
  discoveryMs: number;
  /** How long discovery waits for a server to accept its subscriptions. */
  discoveryConnectMs: number;
  /** After the first report that answers a read, how long a later one still replaces it. */
  readQuietMs: number;
  /** The part of an action's time limit after which the provider answers itself. */
  actionShare: number;
  /** How often the stored connections are compared with the running ones (another instance may change them). */
  syncMs: number;
}

export const TIMINGS = 'zigbee2mqtt.timings';

export const DEFAULT_TIMINGS: Timings = {
  answerMs: 5_000,
  settleMs: 5_000,
  requestMs: 20_000,
  retryMs: 5_000,
  discoveryMs: 2_500,
  discoveryConnectMs: 3_000,
  readQuietMs: 1_500,
  actionShare: 0.9,
  syncMs: 30_000,
};
