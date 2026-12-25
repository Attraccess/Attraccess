// What a device can do, with how each state, action and event reads from and writes to its Zigbee2MQTT topic.
import type { DeviceAction, DeviceEvent, DevicePart, DeviceState, DeviceValue } from '@attraccess/plugins-backend-sdk';
import type { Reason } from '../reasons';
import type { Json } from '../z2m/json';

export interface StateBinding {
  part: string;
  state: DeviceState;
  /** The field of the device's state message. */
  property: string;
  decode(raw: unknown): DeviceValue | null;
}

/** What a later report has to say for the action to count as done; null for one that cannot be confirmed. */
export interface Expectation {
  property: string;
  matches(raw: unknown): boolean;
}

export interface ActionBinding {
  part: string;
  action: DeviceAction;
  /** The payload for the `set` topic; a reason says why the arguments cannot be sent. */
  command(args: Record<string, DeviceValue>): { payload: Json; expect: readonly Expectation[] } | Reason;
}

export interface EventBinding {
  part: string;
  event: DeviceEvent;
  property: string;
}

export interface DeviceModel {
  parts: DevicePart[];
  states: StateBinding[];
  actions: ActionBinding[];
  events: EventBinding[];
}
