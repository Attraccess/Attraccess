/**
 * Devices: what a plugin (or Attraccess itself) offers to flows, the Devices page and the resource page.
 *
 * A provider describes its devices and answers three questions about them: what happens (`observe`), what is a value
 * now (`read`) and do something (`execute`). It keeps its own storage and pairing; the pages for its devices come from
 * the plugin's frontend (`getDeviceUi`) and are shown by Attraccess. Attraccess owns the rest: the flow nodes, limits,
 * hysteresis, baselines, waiting, timeouts, the picker, the device page and the tile. Nothing a provider
 * says here is stored by Attraccess, except the pictures it hands over (`DeviceProvider.picture`).
 */

/** A text in the languages of the user interface. */
export interface DeviceText {
  en: string;
  de: string;
}

export type DeviceValue = number | boolean | string;

export const DEVICE_HEALTH_STATES = ['reachable', 'sleeping', 'stale', 'unreachable', 'faulted', 'unknown'] as const;
/** A provider uses only the states that apply to it. `unknown`: nobody can say. */
export type DeviceHealthState = (typeof DEVICE_HEALTH_STATES)[number];

export interface DeviceHealth {
  state: DeviceHealthState;
  /** Why, as a short stable code or a sentence for the administrator. */
  reason: string | null;
  /** ISO time since when the state holds, when known. */
  since: string | null;
}

/** One choice of an enum state, a choice argument or an event filter. */
export interface DeviceOption {
  value: string;
  name: DeviceText;
}

/**
 * Where the JSON message of a device with an `mqttAddress` holds a value. Attraccess compares it with what an MQTT
 * device somebody defined reads, before it replaces that one: names alone do not say that both mean the same.
 */
export interface DeviceMqttState {
  /** The field, with dots for one inside another: `power`, `color.x`. */
  property: string;
  /** Of a number: the value is the field times this. 1 without it; null when it is computed in another way. */
  factor?: number | null;
  /** Of a `boolean`: the texts that mean true and false, such as `ON` and `OFF`. */
  onValue?: string;
  offValue?: string;
}

/** One field an action sets with its message to `<topic>/set`. */
export interface DeviceMqttWrite {
  /** As in `DeviceMqttState`. */
  property: string;
  /** What it always sends. Without it, `argument` says where the value comes from. */
  value?: string;
  argument?: string;
  /** Of a number: the field is the argument times this. 1 without it; null when it is computed in another way. */
  factor?: number | null;
  /** It happens as well without being sent, such as a light that goes on with its brightness. */
  implied?: boolean;
}

export interface DeviceState {
  /** Stable: saved flow nodes refer to it. */
  key: string;
  name: DeviceText;
  type: 'boolean' | 'number' | 'enum' | 'text' | 'datetime';
  /** As shown next to the value, for example `W`, `kWh` or `°C`. */
  unit?: string | null;
  min?: number;
  max?: number;
  /** The values of an `enum` state. For a `boolean` state optional names of `'true'` and `'false'`. */
  options?: readonly DeviceOption[];
  /** Of a device with an `mqttAddress`: where its message holds the value. */
  mqtt?: DeviceMqttState;
  /** A counter that only grows, until it is reset. A drop never counts as a change. */
  cumulative?: boolean;
  /** The device itself can be asked for this value now. Without it, reads answer what was last pushed. */
  readable?: boolean;
}

/** Narrows an event down to one value of its data. */
export interface DeviceEventFilter {
  /** The field of the event's data that is compared. */
  key: string;
  name: DeviceText;
  type: 'choice' | 'text' | 'number';
  options?: readonly DeviceOption[];
}

export interface DeviceEvent {
  key: string;
  name: DeviceText;
  filters?: readonly DeviceEventFilter[];
  /** The provider can report events that happened while it could not hear the device (`missed`). */
  recoversMissed?: boolean;
}

interface DeviceArgumentBase {
  key: string;
  name: DeviceText;
  description?: DeviceText;
  /** Without it the argument may be left empty and is then not passed to `execute`. */
  required?: boolean;
}

export type DeviceArgument =
  | (DeviceArgumentBase & { type: 'text'; default?: string; multiline?: boolean })
  | (DeviceArgumentBase & {
      type: 'number';
      min?: number;
      max?: number;
      step?: number;
      unit?: string;
      /** How the value is entered; a plain number field by default. */
      control?: 'slider' | 'position' | 'colorTemperature';
      default?: number;
    })
  | (DeviceArgumentBase & { type: 'boolean'; default?: boolean })
  | (DeviceArgumentBase & { type: 'choice'; options: readonly DeviceOption[]; default?: string })
  /** `#rrggbb`. */
  | (DeviceArgumentBase & { type: 'color'; default?: string })
  /** Whole seconds. */
  | (DeviceArgumentBase & { type: 'duration'; min?: number; max?: number; default?: number });

/**
 * One lasting state an action sets. `state` is the key of a state of the same part, or a name of your own when the
 * device does not report it. The value is fixed, or what the caller passed as `argument`; for an on/off state a number
 * counts as on unless it is 0. `value: null`: the action ends what another one had set, as a colour temperature ends a
 * colour.
 */
export type DeviceStateEffect =
  { state: string; value: DeviceValue | null; argument?: never } | { state: string; argument: string; value?: never };

export interface DeviceAction {
  key: string;
  name: DeviceText;
  arguments?: readonly DeviceArgument[];
  /**
   * How long Attraccess waits for the outcome, in seconds; null waits without a limit. It is the last resort: a
   * provider that knows more about its device answers earlier by itself.
   */
  timeoutSeconds: number | null;
  /** The device can confirm this action. Without it, `sent` is all anybody can know and counts as done. */
  confirms: boolean;
  /**
   * The action has a real-world effect that people should confirm before an administrator tries it on the device page,
   * such as opening a door. The provider decides: Attraccess refuses a test run of a guarded action that was not
   * confirmed. Flows are not asked.
   */
  guard?: { text: DeviceText };
  /**
   * The lasting states the action sets, the main one first. Attraccess remembers what flows set last and restores it
   * with the same action after the device was away. Only for what may be repeated at any later time: never for a
   * toggle, a pulse, opening or unlocking, a movement, a message or a job. Without it the action is never repeated.
   */
  sets?: readonly DeviceStateEffect[];
  /** Of a device with an `mqttAddress`: everything the action sets. Without it nobody can compare it with a message. */
  mqtt?: readonly DeviceMqttWrite[];
}

/** A part of a device with its own states, events and actions: a socket, a channel, a lock behind a bridge. */
export interface DevicePart {
  /** Stable: saved flow nodes refer to it. */
  key: string;
  name: DeviceText;
  /** Offers only what belongs to the device as a whole, such as its battery; never preselected next to other parts. */
  secondary?: boolean;
  states: readonly DeviceState[];
  events: readonly DeviceEvent[];
  actions: readonly DeviceAction[];
}

/** The key of the only part of a device that has no parts; the user interface then shows no part at all. */
export const MAIN_DEVICE_PART = 'main';

/** Something an administrator should look at, shown with the device on the resource page. */
export interface DeviceAttention {
  key: string;
  severity: 'info' | 'warning' | 'danger';
  text: DeviceText;
  /** A page of the app where it can be solved: the device page, one of its tabs or the plugin's Settings section. */
  link?: string;
}

export interface DeviceDescription {
  /** Stable and unique in the provider: saved flow nodes refer to it. Never an address that can change. */
  id: string;
  name: string;
  /** What the device is, in a word or two, such as `iPad`. Shown behind the name of the provider. */
  kind?: DeviceText;
  parts: readonly DevicePart[];
  health: DeviceHealth;
  /** Without news the device counts as `sleeping`, not as `unreachable`, as devices with a battery do. */
  sleeps?: boolean;
  /** `remove` works: the device page offers Delete. */
  removable?: boolean;
  /** `rename` works: the device page offers a name field. */
  renamable?: boolean;
  attention?: readonly DeviceAttention[];
  /**
   * Another device stands for this one, for example after its hardware moved to another protocol. Attraccess leaves this
   * device out of the list and the pickers as long as the other one can be described; it stays usable by flows that
   * name it, and its page opens by its address.
   */
  replacedBy?: DeviceReplacement;
  /**
   * What this device can do beyond its parts, as short codes of the provider. Passed to the provider's own pieces of
   * the device page, for example to leave out a tab the device has no use for.
   */
  features?: readonly string[];
  /**
   * Where the device is heard on an MQTT server, when it is: the topic its messages are on or below. Attraccess uses it
   * to recognise a device somebody defined by hand over the same topics. Its pages offer to replace one only by a
   * device of Zigbee2MQTT so far.
   */
  mqttAddress?: { serverId: number; topic: string };
  /** What picture stands for the device. Without it, or without a picture for it, a neutral icon is shown. */
  picture?: DevicePictureKeys;
}

/** The device that stands for another one. */
export interface DeviceReplacement {
  provider: string;
  deviceId: string;
  /** Which part of the other device stands for which part here; a part that is not listed keeps its key. */
  parts?: Readonly<Record<string, string>>;
}

/**
 * Names the pictures of a device; the provider hands them over in `picture`. Keys are unique within the provider and at
 * most 200 characters long.
 */
export interface DevicePictureKeys {
  /** Which product this is, stable. Devices with the same value share a picture. Never shown as text. */
  product?: string;
  /** Shown when there is no product picture. */
  logo?: string;
}

export type DevicePictureKind = keyof DevicePictureKeys;

export interface DevicePictureRequest {
  kind: DevicePictureKind;
  key: string;
  /** Aborted when Attraccess stops waiting. */
  signal: AbortSignal;
}

/** One value as it is known. Unavailable is explicit: `value` is then null, never 0, off or an empty text. */
export interface DeviceReading {
  available: boolean;
  value: DeviceValue | null;
  unit: string | null;
  observedAt: string | null;
  freshness: 'fresh' | 'stale' | 'unknown';
  /** Null when nothing is said about it; `inferred` for a value that was concluded, not reported. */
  quality: string | null;
  /**
   * Why it is unavailable: `not_reported`, `stale`, `device_unreachable`, `timeout`, `provider_unavailable` or a code
   * or sentence of the provider. `nothing_yet`: there is nothing to report so far (a lock never had an alarm); the
   * first value then is a change.
   */
  reason: string | null;
  lastKnown: { value: DeviceValue; observedAt: string | null } | null;
}

/** An available reading; everything not given takes its usual value. */
export function deviceReading(value: DeviceValue, details: Partial<Omit<DeviceReading, 'value'>> = {}): DeviceReading {
  return {
    available: true,
    value,
    unit: null,
    observedAt: null,
    freshness: 'fresh',
    quality: 'good',
    reason: null,
    lastKnown: null,
    ...details,
  };
}

/** A reading without a value. What `known` held is kept as the last known value. */
export function unavailableReading(
  reason: string,
  known: DeviceReading | null = null,
  details: Partial<Pick<DeviceReading, 'unit' | 'observedAt' | 'freshness'>> = {},
): DeviceReading {
  return {
    available: false,
    value: null,
    unit: known?.unit ?? null,
    observedAt: null,
    freshness: reason === 'stale' || known?.freshness === 'stale' ? 'stale' : 'unknown',
    quality: null,
    reason,
    lastKnown:
      known?.lastKnown ?? (known && known.value !== null ? { value: known.value, observedAt: known.observedAt } : null),
    ...details,
  };
}

export interface DeviceStateRef {
  part: string;
  state: string;
}

export interface DeviceStateReading extends DeviceStateRef {
  reading: DeviceReading;
}

export interface DeviceEventOccurrence {
  part: string;
  event: string;
  /** The source's own ID of the event, when it has one: the same one never starts a flow twice. */
  id?: string;
  data: Record<string, unknown>;
  observedAt: string;
  /** Found out afterwards: it happened while the provider could not hear the device. */
  missed?: boolean;
}

/**
 * What a provider tells Attraccess about a device it observes. Calls are applied in order and at once; none of them
 * throws. After the observation was released, calls are ignored.
 */
export interface DeviceObserver {
  /**
   * The device as a whole, as it is now: the first thing said, and again after every interruption. Its values were not
   * seen changing, so they are baselines. `settling`: reports that arrived while it was read still follow; `settled`
   * ends that. Until then no value counts as current for a wait.
   */
  snapshot(device: DeviceDescription, readings: readonly DeviceStateReading[], options?: { settling?: boolean }): void;
  settled(): void;
  /**
   * Values as they are now. `live`: they were seen changing, as it happened. Not live: found by asking, or counting
   * again only because the device is back.
   */
  readings(changes: readonly DeviceStateReading[], options: { live: boolean }): void;
  /** When the health decides whether values count, `readings` follows with the values as they are then. */
  health(health: DeviceHealth): void;
  event(occurrence: DeviceEventOccurrence): void;
  /** The name, parts or choices changed; null: the device no longer exists. One that came back starts with `snapshot`. */
  device(device: DeviceDescription | null): void;
  /**
   * The provider no longer hears the device or its source. Known values are only the last known ones until the next
   * `snapshot`, which is compared with what was known before. The health stays as it was last said, so say it first:
   * `unreachable` when the device cannot be reached, `unknown` when nobody can tell.
   */
  interrupted(reason: string): void;
}

export interface DeviceFocusOptions {
  /** Somebody looks at the health of the device, such as a flow that starts when it changes, or a page. */
  health?: boolean;
}

export interface DeviceObservation {
  release(): void;
  /**
   * For a provider that fetches values itself, such as by polling: the states somebody looks at, and whether somebody
   * looks at the health. Called again whenever that changes; until the first call nothing needs to be fetched. With
   * `health` the provider has to find out whether the device answers, even when `states` is empty. Others report
   * everything anyway and leave it out.
   */
  focus?(states: readonly DeviceStateRef[] | 'all', options?: DeviceFocusOptions): void;
  /**
   * Events told since the device is heard that its source still holds, such as messages a broker kept, with the same
   * IDs. Asked when this instance begins to start flows later than it began to observe, so that none is lost.
   */
  kept?(): readonly DeviceEventOccurrence[];
}

export interface DeviceReadRequest extends DeviceStateRef {
  deviceId: string;
  /** Milliseconds left to answer. A later answer is not used. */
  timeoutMs: number;
}

export const DEVICE_ACTION_OUTCOMES = [
  'confirmed',
  'sent',
  'rejected',
  'unconfirmed',
  'refused',
  'unreachable',
] as const;
/**
 * `confirmed`: the device did it. `sent`: handed over, and nobody can know more. `rejected`: the device said no.
 * `unconfirmed`: sent, but the device never confirmed it; it may have acted. `refused`: not sent, on purpose.
 * `unreachable`: not sent, because the device could not be reached.
 */
export type DeviceActionOutcome = (typeof DEVICE_ACTION_OUTCOMES)[number];

export interface DeviceActionRequest {
  deviceId: string;
  part: string;
  action: string;
  /** By argument key, checked against the action's description. */
  arguments: Record<string, DeviceValue>;
  /**
   * `test`: an administrator tried the action on the Devices page. `restore`: Attraccess puts back what a flow set
   * last, after the device was away.
   */
  origin: 'flow' | 'test' | 'restore';
  /**
   * A UUID that names this one execution; a node that runs again, as in a loop, gets another one. A provider that sends
   * it along lets the device recognise a message it received twice.
   */
  executionId: string;
  /** Groups the parts of one control node in one run; null outside a flow. */
  correlationId: string | null;
  /**
   * The flow run and node, for the provider's own log; null outside a flow. `sessionChangeId` is there while the run is
   * part of a session start or stop, which has not taken place yet and does not when the action fails. It is for the
   * devices of Attraccess itself: nothing tells a plugin how that change went.
   */
  flow: { runId: string; nodeId: string; /** @internal */ sessionChangeId?: string } | null;
}

export interface DeviceActionResult {
  outcome: DeviceActionOutcome;
  /** A short stable code or a sentence that says why it did not work. */
  reason?: string | null;
  /** The same in both languages, for a sentence. The device page then shows it in the language of the person. */
  reasonText?: DeviceText;
  /** What the device answered. */
  data?: unknown;
}

export interface DeviceProvider {
  /** As shown to administrators, for example `Matter`. */
  readonly name: string;
  /**
   * What a person needs besides `resources.update` to do something with a device on the device page, for example the
   * permission the plugin's own endpoint for the same thing needs. Core refuses with 403 when one is missing. Flows
   * are not affected.
   */
  readonly permissions?: {
    readonly remove?: readonly string[];
    readonly rename?: readonly string[];
    /** To try an action (`POST /devices/:provider/:deviceId/actions`). */
    readonly execute?: readonly string[];
    /** To ask the device itself for a value (**Read now**, `POST /devices/:provider/:deviceId/read`). */
    readonly read?: readonly string[];
  };
  /** Every device. Throw when nobody can say now; an empty list says there is none. */
  list(): Promise<readonly DeviceDescription[]>;
  /** One device, or null when it no longer exists. Throw when nobody can say now. */
  describe(deviceId: string): Promise<DeviceDescription | null>;
  /**
   * Reports everything about a device until the observation is released. Also for a device that does not exist (yet):
   * `device(null)`. One observation per device at a time.
   */
  observe(deviceId: string, observer: DeviceObserver): DeviceObservation;
  /** Asks the device itself. Only called for states with `readable`. Never answers with an older value. */
  read?(request: DeviceReadRequest): Promise<DeviceReading>;
  /** Does it once, never again by itself. A rejection means it is unknown what happened. */
  execute(request: DeviceActionRequest): Promise<DeviceActionResult>;
  /** Removes the device. Only called for a device that said `removable`. Throw when it cannot be done. */
  remove?(deviceId: string): Promise<void>;
  /** Gives the device another name. Only called for a device that said `renamable`. Throw when it cannot be done. */
  rename?(deviceId: string, name: string): Promise<void>;
  /**
   * A picture as PNG, JPEG or WebP of at most 5 MB, within 30 seconds; null when there is none. Attraccess asks in the
   * background, shrinks the answer, keeps it and serves it itself: it is asked again only when the plugin's version
   * changes, a week after the answer was null, and after an error. Throw when it cannot be found out now.
   */
  picture?(request: DevicePictureRequest): Promise<Uint8Array | null>;
}

export interface DeviceProviderRegistration {
  /**
   * Whether this instance can talk to the devices now. Only then do its devices start flows here. A provider is not
   * ready until it says so. `reason` tells administrators why not.
   */
  setReady(ready: boolean, reason?: DeviceText): void;
  /** Devices were added, removed or renamed. */
  changed(): void;
  /** The provider is gone; called by the plugin when it stops. */
  unregister(): void;
}

/**
 * Offers this plugin's devices. One provider per plugin. Saved flows name it by a key that Attraccess derives from the
 * plugin's name: `shelly` for `shelly` as well as for `@attraccess/plugin-shelly`; every other name is the key as it
 * is. A plugin that is renamed loses the devices of saved flows.
 */
export interface PluginDevicesContext {
  /**
   * Throws when the key is taken: by a plugin that offers devices already, or by Attraccess itself, which offers
   * devices as `http`, `mqtt` (the HTTP and MQTT devices administrators define) and `companion`.
   */
  register(provider: DeviceProvider): DeviceProviderRegistration;
}
