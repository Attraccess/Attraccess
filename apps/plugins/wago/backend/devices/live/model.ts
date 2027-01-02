import type { DropReason } from '../../../shared/capabilities';
import type { DiagnosticStream } from './envelope';

/** The last message about one category of one channel, with whether something since made it uncertain. */
export type ChannelSample = {
  controllerId: number;
  channelId: string;
  category: 'state' | 'measurement' | 'fault';
  value: unknown;
  timestamp: string;
  sequence: number;
  streamId: string;
  unit?: string;
  kind?: 'live' | 'cumulative';
  revision?: number | null;
  contentHash?: string | null;
  receivedAt: number;
  invalidated?: boolean;
};

/** What the last state message said about the controller as a whole. */
export type ControllerState = {
  streamId: string;
  timestamp: string;
  connected: boolean;
  hardwareAvailable?: boolean;
  revision: number | null;
  contentHash: string | null;
  manualOutputChannelIds: string[];
};

/** Everything heard from one controller. */
export type ControllerValues = DiagnosticStream & {
  heartbeatAt?: string;
  /** When that heartbeat arrived, by the server's clock. */
  heartbeatReceivedAt?: number;
  /** Messages the controller dropped by reason; only from runtimes that advertise bounded messages. */
  dropCounts?: Record<DropReason, number>;
  legacyHeartbeatSequence?: number;
  /** The newest MQTT connection heard from the active stream, and the one the last will reported as gone. */
  connection?: number;
  lostConnection?: number;
  state?: ControllerState;
  /** Measurements from before this source time do not count: the controller was interrupted since. */
  notBefore: number;
  inputs: Map<string, ChannelSample>;
  outputs: Map<string, ChannelSample>;
  measurements: Map<string, ChannelSample>;
  faults: Map<string, ChannelSample>;
};

/**
 * Something was admitted from a controller. With a channel, it was that channel's measurement or fault;
 * `interrupted` says the controller restarted or its connection is gone.
 */
export type ValueChange = { controllerId: number; channelId?: string; fault?: ChannelSample; interrupted?: boolean };

export type SampleFreshness = { stale: boolean; offline: boolean; connectionStale: boolean; available: boolean };

export type SampleQuery = { controllerId: number; channelId: string; category: string };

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
