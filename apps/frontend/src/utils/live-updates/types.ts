import type { MqttExplorerEvent } from '@attraccess/shared';
import type {
  BillingTransaction,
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
export interface LivePayloads {
  resource: {
    resourceId?: number;
    eventType?: string;
    inUse?: boolean;
    activeSessionCount?: number;
    maxParallelSessions?: number;
    timestamp?: string;
    /** `release_denied`: why a card was refused at a reader (also set on health events). */
    reason?: string | null;
    /** `release_denied`: the reader kind. Web, API and supervision denials are never forwarded. */
    origin?: 'reader' | 'plugin_reader';
    /** `release_denied`: absent for viewers without full activity access (unless it is their own denial) and for unknown cards. */
    userId?: number;
    userName?: string;
    /** `release_denied`: when it happened (ISO). */
    at?: string;
  };
  /** Which resource changed, nothing more: the status chips refetch through the redacting status endpoint. */
  'resources-status': { resourceId: number; eventType: string; timestamp: string };
  'flow-logs': ResourceFlowLog;
  billing: BillingTransaction;
  messaging: Message;
  notifications: SystemNotificationLiveEvent;
  supervision: SupervisionLiveEvent;
  'mass-introduction': MassIntroductionLiveEventDto;
  'mqtt-messages': MqttExplorerEvent;
}
