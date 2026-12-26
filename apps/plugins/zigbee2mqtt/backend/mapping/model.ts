// What a device can do, with how each state, action and event reads from and writes to its Zigbee2MQTT topic.
import type {
  DeviceAction,
  DeviceEvent,
  DeviceMqttState,
  DeviceMqttWrite,
  DevicePart,
  DeviceState,
  DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import type { Reason } from '../reasons';
import type { Json } from '../z2m/json';

/** `config` and `diagnostic` are about the device itself, as Zigbee2MQTT says; what it is for has none. */
type Category = 'config' | 'diagnostic';

export interface StateBinding {
  part: string;
  state: DeviceState;
  /** The field of the device's state message. */
  property: string;
  /** How `decode` reads the field, for who compares it with a hand-made MQTT device. */
  reads?: Omit<DeviceMqttState, 'property'>;
  category?: Category;
  decode(raw: unknown): DeviceValue | null;
}

/** What a later report has to say for the action to count as done; null for one that cannot be confirmed. */
export interface Expectation {
  property: string;
  /** `before` is the value as it was known when the command was sent; undefined when it was not. */
  matches(raw: unknown, before: unknown): boolean;
}

export interface ActionBinding {
  part: string;
  action: DeviceAction;
  /** What `command` sends, for the same comparison; without it nobody can tell. */
  sets?: readonly DeviceMqttWrite[];
  category?: Category;
  /** The payload for the `set` topic; a reason says why the arguments cannot be sent. */
  command(args: Record<string, DeviceValue>): { payload: Json; expect: readonly Expectation[] } | Reason;
}

interface EventBinding {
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
