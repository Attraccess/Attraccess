import type { BridgeInfo, Z2mDevice, Z2mGroup } from '../z2m/messages';

export interface BridgeConfig {
  id: number;
  name: string | null;
  mqttServerId: number;
  baseTopic: string;
}

/** What Zigbee2MQTT last listed. Kept in storage, so its devices are described while it cannot be heard. */
export interface Inventory {
  info: BridgeInfo | null;
  devices: Z2mDevice[];
  groups: Z2mGroup[];
}

/** `no_answer`: the server is there, but nothing answers below the base topic. */
export type BridgeStatus = 'connecting' | 'online' | 'offline' | 'no_answer' | 'server_unreachable';

export type JoinStatus = 'joined' | 'interviewing' | 'ready' | 'failed';

export interface Join {
  ieee: string;
  name: string;
  status: JoinStatus;
  /** Milliseconds since 1970. */
  at: number;
}

export type BridgeChange =
  /** The status changed; `online` or not. */
  | { kind: 'link' }
  | { kind: 'inventory' }
  | { kind: 'state'; name: string; values: Record<string, unknown>; retained: boolean }
  | { kind: 'availability'; name: string }
  | { kind: 'join'; join: Join }
  /** Somebody asked Zigbee2MQTT for something: this instance, another one or Zigbee2MQTT's own frontend. */
  | { kind: 'request'; command: string; payload: Record<string, unknown> }
  | { kind: 'response'; command: string; payload: Record<string, unknown> };

export class BridgeRequestError extends Error {
  constructor(
    message: string,
    readonly reason: 'refused' | 'timeout' | 'offline',
  ) {
    super(message);
    this.name = 'BridgeRequestError';
  }
}
