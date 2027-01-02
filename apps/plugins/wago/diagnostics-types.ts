import type { DropReason } from './shared/capabilities';

export type Freshness = 'missing' | 'invalid' | 'future' | 'stale' | 'fresh';

/** What the front panel and the controller page show of a controller now. */
export interface WagoDiagnostics {
  controllerId: number;
  /** CC100 order number detected at commissioning; null when unknown (controllers then show the 751-9301 terminals). */
  controllerModel?: string | null;
  connectivity: string;
  heartbeatFreshness: Freshness;
  capabilities: string[];
  incompatible: boolean;
  /** Messages the controller dropped unanswered, by reason; null for runtimes without bounded messages. */
  dropCounts: Record<DropReason, number> | null;
  configuration: {
    publishedRevision: number | null;
    publishedState: string | null;
    appliedRevision: number | null;
    revisionMismatch: boolean;
    rejected: boolean;
    rejectionErrors: Array<{ path: string; code: string }>;
  };
  manualOutputChannelIds?: string[];
  channels: Array<{
    id: string;
    samples: Array<{
      kind: 'input' | 'output' | 'measurement';
      value: boolean | number;
      /** The wire unit of a measurement, such as `millihertz`. */
      unit?: string;
      current: boolean;
    }>;
    current: boolean;
    fault: { code: string; receivedAt: string } | null;
  }>;
  /**
   * Channels configured with `enabled: false`. The runtime never polls or publishes them, so they have
   * no samples and are not counted in `channels`. Always sent by this server; optional for older ones.
   */
  disabledChannels?: Array<{ id: string; availability: 'disabled' }>;
  /** The channels that flows use. */
  references: Array<{ channelId: string }>;
}
