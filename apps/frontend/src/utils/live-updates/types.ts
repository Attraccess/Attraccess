import type { MqttExplorerEvent } from '@attraccess/shared';
import type {
  BillingTransaction,
  DeviceAttentionDto,
  MassIntroductionLiveEventDto,
  Message,
  ResourceFlowLog,
  SupervisionRequestDto,
} from '@attraccess/react-query-client';

export interface SystemNotificationLiveEvent {
  category?: string;
  title: string;
  body?: string;
  url?: string;
  severity?: 'info' | 'warning' | 'critical';
}

export enum SupervisionLiveEventType {
  REQUESTED = 'requested',
  EXPIRED = 'expired',
  RESOLVED = 'resolved',
  REJECTED = 'rejected',
}

export interface SupervisionLiveEvent {
  type: SupervisionLiveEventType;
  requestId: string;
  request: SupervisionRequestDto | null;
}

// Shared with the API (libs/shared/src/lib/mqtt-explorer.ts). A failed broker
// subscription reaches the client as a rejected frame (onUnavailable).
export type {
  MqttExplorerEvent as MqttExplorerLiveEvent,
  MqttExplorerMessage as MqttExplorerLiveMessage,
} from '@attraccess/shared';
/** What a device says while its page is open: all its values and health, or one event. */
export type DeviceLiveUpdate =
  | {
      eventType: 'values';
      name?: string;
      health: { state: string; reason: string | null; since: string | null };
      interrupted: string | null;
      /** Only when the provider described the device anew. */
      attention?: DeviceAttentionDto[];
      readings: {
        part: string;
        state: string;
        reading: {
          available: boolean;
          value: number | boolean | string | null;
          unit: string | null;
          observedAt: string | null;
          freshness: 'fresh' | 'stale' | 'unknown';
          quality: string | null;
          reason: string | null;
          lastKnown: { value: number | boolean | string; observedAt: string | null } | null;
        };
      }[];
    }
  | {
      eventType: 'event';
      part: string;
      event: string;
      data: Record<string, unknown>;
      observedAt: string;
      missed: boolean;
    };

export interface LivePayloads {
  device: DeviceLiveUpdate;
  resource: {
    resourceId?: number;
    eventType?: string;
    inUse?: boolean;
    activeSessionCount?: number;
    maxParallelSessions?: number;
    timestamp?: string;
  };
  /** The viewer's own card, refused at a reader of this machine. Only its owner receives it. */
  'release-denied': {
    resourceId: number;
    eventType: 'release_denied';
    reason: string | null;
    origin: 'reader' | 'plugin_reader';
    at: string;
  };
  /** Which resource changed, nothing more: the status chips refetch through the redacting status endpoint. */
  'resources-status': { resourceId: number; eventType: string; timestamp: string };
  'flow-logs': ResourceFlowLog;
  billing: BillingTransaction;
  messaging: Message;
  notifications: SystemNotificationLiveEvent;
  /** The bell, the centre list and the system alert banner fetch again. */
  'notification-centre': { eventType: 'changed'; reason: 'entries' | 'alerts' };
  supervision: SupervisionLiveEvent;
  'mass-introduction': MassIntroductionLiveEventDto;
  'mqtt-messages': MqttExplorerEvent;
}
