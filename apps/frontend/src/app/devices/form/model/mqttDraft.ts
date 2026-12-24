import type { MqttDeviceDefinition } from '@attraccess/application-models';
import type { DraftAction, DraftDevice, DraftKeyed, DraftState } from './draft';

// An MQTT device in the form: the one server it is on, and states, events, availability and actions on its topics.

export interface DraftMqttSource {
  topic: string;
  qos: number | null;
  staleAfterMinutes: number | null;
}

export interface DraftMqttRequest {
  topic: string;
  payload: string;
  qos: number | null;
  retain: boolean | null;
  reply: { topic: string; timeoutSeconds: number | null } | null;
}

export interface DraftEvent extends DraftKeyed {
  topic: string;
  qos: number | null;
  includeRetained: boolean;
  match: { path: string; value: string } | null;
}

export interface DraftAvailability {
  topic: string;
  path: string;
  online: string;
  offline: string;
}

export type MqttDraftState = DraftState<DraftMqttSource>;
export type MqttDraftAction = DraftAction<DraftMqttRequest>;

export interface MqttDeviceDraft extends DraftDevice<DraftMqttSource, DraftMqttRequest> {
  discoveryId: string | null;
  /** What the search or a template recognised the device by; not shown in the form. */
  picture?: MqttDeviceDefinition['picture'];
  /** Null until one is chosen. */
  serverId: number | null;
  availability: DraftAvailability | null;
  events: DraftEvent[];
}
