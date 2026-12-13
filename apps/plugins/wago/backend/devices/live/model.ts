import type { WagoOperationalMessage } from '../../protocol/index';

/** The last message about one category of one channel, with whether something since made it uncertain. */
export type ChannelSample = {
  controllerId: number;
  hardwareId: string;
  channelId: string;
  category: WagoOperationalMessage['category'];
  value: unknown;
  timestamp: string;
  sequence: number;
  streamId: string;
  unit?: string;
  kind?: 'live' | 'cumulative';
  revision?: number | null;
  contentHash?: string | null;
  receivedAt: number;
  offline?: boolean;
  invalidated?: boolean;
};

export type SampleFreshness = { stale: boolean; offline: boolean; connectionStale: boolean; available: boolean };

export type SampleQuery = { controllerId: number; channelId: string; category: string };

export type OperationalStream = {
  active: string;
  latestSourceTime: number;
  sampleNotBefore: number;
  stateTimestamp?: number;
  exhausted?: boolean;
  retired: Set<string>;
  sequences: Map<WagoOperationalMessage['category'], number>;
  /** The newest MQTT connection of this stream, from runtimes that number them. */
  connection?: number;
};

/** Whether what a controller reports counts now, and if not, why. */
export type ControllerConnection =
  | 'current'
  /** No state message since this server started. */
  | 'unheard'
  | 'offline'
  | 'stale'
  /** Too many restarts to tell a new message from a replayed one. */
  | 'untracked'
  | 'hardware_unavailable'
  /** The controller does not report the applied configuration (yet). */
  | 'configuration_pending';

/**
 * Something about a controller changed: `fault` is the new fault message when that was it. Without a controller, any
 * of them may have been added, removed or configured.
 */
export type LiveChange = { controllerId: number | null; fault?: ChannelSample };

export const MAX_CACHE_ENTRIES = 2_000;

export const MAX_RETIRED_STREAMS = 128;

/** How long an unchanged fault that a fast-heartbeat runtime repeats every 10 s is not reported again. */
export const FAST_REPEAT_REPORT_MS = 25_000;

export class LiveSubscriptionError extends Error {
  constructor(readonly mqttError: unknown) {
    super(String(mqttError));
  }
}
