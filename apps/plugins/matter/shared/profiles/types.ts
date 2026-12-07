// Types of the standard profile catalogue, the device-type manifest (ATT-1548): typed, serializable data the backend,
// the device page and the "Matter control" flow node share. Every device type is described once, here, as data: its
// values, its commands, how each command is drawn (control kind, group, reflected value), when it is offered
// (features, dynamic constraints) and what it warns about. No functions: value converters are referenced by name
// (`converters.ts`), and the backend binds special normalizers and derivations by name.
import type { AttributeName, ClusterName } from './clusters';
import type { ConverterName } from './converters';

/** The stable keys of the standard profiles. Never rename one: flows and stored rows reference them. */
export const PROFILE_KEYS = [
  'onOff',
  'dimmable',
  'doorLock',
  'windowCovering',
  'colorLight',
  'valve',
  'fan',
  'contact',
  'occupancy',
  'temperature',
  'humidity',
  'smokeCoAlarm',
  'leak',
  'rain',
  'freeze',
  'airQuality',
  'co2',
  'pm1',
  'pm25',
  'pm10',
  'tvoc',
  'illuminance',
  'pressure',
  'flow',
  'battery',
  'electricalPower',
  'electricalEnergy',
  'reachability',
  'health',
] as const;
export type ProfileKey = (typeof PROFILE_KEYS)[number];

/** Matched profiles are listed group by group in this order, and by profile key inside a group. */
export const PROFILE_GROUPS = ['actuator', 'sensor', 'battery', 'energy', 'reachability', 'health'] as const;
export type ProfileGroup = (typeof PROFILE_GROUPS)[number];

/**
 * UCUM-style unit codes of a value as it is shown (after its converter). A boolean or enum value has no unit.
 * `1/m3` is particles per cubic metre.
 */
export const UNITS = [
  'Cel',
  '%',
  'W',
  'V',
  'mV',
  'A',
  'kWh',
  'ppm',
  'ppb',
  'ppt',
  'mg/m3',
  'ug/m3',
  'ng/m3',
  '1/m3',
  'Bq/m3',
  'lx',
  'kPa',
  'm3/h',
  'mired',
  'K',
  's',
] as const;
export type Unit = (typeof UNITS)[number];
export type ValueType = 'boolean' | 'number' | 'enum' | 'string' | 'datetime';

/**
 * How much a value matters to its profile when the device does not list its attribute. `required`: the profile cannot
 * work without it (unsupported). `expected`: the specification or a feature says it is there (partial). `optional`:
 * listed as missing only.
 */
export type Presence = 'required' | 'expected' | 'optional';

export type Constraints = { min?: number; max?: number; step?: number; enum?: readonly string[] };

/** Where a value comes from: a cluster and one of its attributes. A wrong pairing does not compile. */
export type AttributeSource = { [C in ClusterName]: { cluster: C; attribute: AttributeName<C> } }[ClusterName];

/**
 * A value computed by the backend from something other than one attribute, bound by name: the node's health and
 * value quality, a feature bit, the lock's condition and last change, the battery's last replacement and type.
 */
export type Derivation =
  | 'healthState'
  | 'valueQuality'
  | 'reachable'
  | 'feature'
  | 'lockCondition'
  | 'lockLastChange'
  | 'lockAlarm'
  | 'batteryLastReplaced'
  | 'batteryType';

/** A plain JSON value of the wire (what the device reports or a command field takes). */
export type WireValue = number | boolean | string | null | { readonly [key: string]: WireValue } | readonly WireValue[];

export interface ValueDefinition<V extends string = string> {
  key: V;
  type: ValueType;
  unit: Unit | null;
  labelKey: string;
  /** Where the value comes from; the first listed source whose cluster the endpoint has wins. Empty: derived. */
  sources: readonly AttributeSource[];
  presence: Presence;
  /** Feature bits of the source cluster that must all be set for the value to exist at all. */
  requiresFeatures?: readonly string[];
  /** Static constraints, in the shown unit; a normalizer may narrow them with what the device reports. */
  constraints?: Constraints;
  /** Energy values only: a running counter, or the energy of one reporting period. */
  kind?: 'cumulative' | 'periodic';
  /**
   * `constraint`: read only to narrow other values or command arguments (a device's MinMeasuredValue, a light's
   * physical colour temperature range, a fan's mode sequence); never shown.
   */
  role?: 'constraint';
  /** Turns the wire value into the shown one (`converters.ts`). Without one: a boolean, a plain number or an enum index. */
  converter?: ConverterName;
  /** The value's unit comes from another value of the profile (a concentration's MeasurementUnit). */
  unitFrom?: V;
  /** Computed by the backend rather than read from one attribute. `feature` reads `feature` of `featureCluster`. */
  derive?: Derivation;
  /** For `derive: 'feature'`: the feature bit whose presence is the value. */
  feature?: { cluster: ClusterName; name: string };
  /** The shown values that are an alarm: they stand out on the device page and in the device list. */
  alarm?: readonly (string | boolean)[];
  /** The shown values that ask for attention without being an alarm (a low battery, a hardware fault). */
  attention?: readonly (string | boolean)[];
}

/**
 * How a command or argument is drawn on the device page and in the flow node. `button`: a command without arguments.
 * `slider`: a level or speed. `position`: 0–100 % lift or tilt. `colorTemperature`: mireds on the wire, shown as kelvin.
 * `color`: hue/saturation or XY, picked as one colour. `modeSelect`: one of the modes the device supports. `duration`:
 * seconds. `number` and `toggle`: plain inputs.
 */
export const CONTROL_KINDS = [
  'button',
  'slider',
  'position',
  'colorTemperature',
  'color',
  'modeSelect',
  'duration',
  'number',
  'toggle',
] as const;
export type ControlKind = (typeof CONTROL_KINDS)[number];

/** One choice of an `enum` argument: the wire value and its label. */
export interface ArgumentOption {
  value: number;
  key: string;
  labelKey: string;
}

export interface CommandArgument<V extends string = string> {
  name: string;
  /** `enum`: a wire number from `options`. `duration`: whole seconds. */
  type: 'integer' | 'number' | 'boolean' | 'enum' | 'duration';
  required: boolean;
  /** Bounds of the wire value. */
  min?: number;
  max?: number;
  step?: number;
  labelKey: string;
  /** How the argument is drawn; defaults by type (`number`, `toggle`, `modeSelect`, `duration`). */
  control?: ControlKind;
  /** The wire value is shown converted (100ths of a percent as %, mireds as kelvin). */
  converter?: ConverterName;
  /** The shown unit, after the converter. */
  unit?: Unit;
  /** Sent when the argument is not given (`null` sends an explicit null, as Matter's "use the device default"). */
  default?: number | boolean | null;
  /** Feature bits of the command's cluster that must all be set for the argument to be offered. */
  requiresFeatures?: readonly string[];
  /** Bounds and choices read from the device: values of this profile with `role: 'constraint'`. */
  constraintsFrom?: { min?: V; max?: V; step?: V; options?: V };
  /** The value whose current state the control starts from (a slider starts at the current level). */
  reflects?: V;
  options?: readonly ArgumentOption[];
}

/** What a direct command does that needs an explicit confirmation. */
export type CommandConfirmation = 'unlock' | 'unbolt' | 'power-on';

/** How the requested wire value of a command's state attribute follows from its arguments. */
export type RequestedValue = { const: WireValue } | { arg: string } | { toggle: true };

/**
 * The attribute a command changes and the value it asks for. A report of that value (or of one of `also`) confirms
 * the command; a command without an effect cannot be executed.
 */
export interface CommandEffect<V extends string = string> {
  value: V;
  requested: RequestedValue;
  /** Other reported values that also confirm the command (Unbolt: unlatched, or unlocked right after). */
  also?: readonly WireValue[];
  /**
   * Reported values that mean the device is still on its way (a motorised valve's `transitioning`). One still reported
   * when the confirmation window ends leaves the result open (`unconfirmed`); it does not contradict the command.
   */
  pending?: readonly WireValue[];
  /**
   * Feature bits of the command's cluster that must all be set for the value to confirm the command (a covering's
   * target position exists only with lift and position-aware lift). Without them nothing can confirm it: the command is
   * still sent and ends `unconfirmed` once the device accepted it.
   */
  requiresFeatures?: readonly string[];
  /** A second attribute the command changes (a level above 0 switches On/Off on). */
  implies?: { source: AttributeSource; positiveArg: string };
}

/** Why a command is refused although the device offers it, read from a value of the profile. */
export interface CommandRefusal<V extends string = string> {
  value: V;
  equals: WireValue;
  reason: 'pin_required';
}

interface CommandDefinitionBase<V extends string = string> {
  id: string;
  /** The specification's command or attribute name. */
  name: string;
  labelKey: string;
  cluster: ClusterName;
  args: readonly CommandArgument<V>[];
  /** A feature of the cluster that makes the device refuse the command (On/Off `offOnly` refuses On and Toggle). */
  excludedByFeature?: string;
  /** Feature bits of the cluster that must all be set for the command to be offered (Unbolt needs `unbolting`). */
  requiresFeatures?: readonly string[];
  /** A direct command needs an explicit confirmation (see `requiresConfirmation`). Flows do not use this. */
  confirmation?: CommandConfirmation;
  /** Sent as a timed interaction (DoorLock commands). */
  timed?: boolean;
  /**
   * How the command is drawn: `button` without arguments; a command whose arguments form one control (`color`)
   * names it here; otherwise each argument is drawn by its own control kind next to a send button.
   */
  control: ControlKind;
  /** For `control: 'color'`: which colour space the arguments use. */
  colorSpace?: 'hs' | 'xy';
  effect?: CommandEffect<V>;
  refusedWhen?: CommandRefusal<V>;
  /** The text shown when the device does not have the feature the command needs ("Unbolt not supported"). */
  unsupportedLabelKey?: string;
}

/** A cluster command. */
export interface InvokeCommandDefinition<V extends string = string> extends CommandDefinitionBase<V> {
  kind: 'invoke';
  commandId: number;
  /** Constant fields sent with every invoke (Level Control's options masks). */
  fields?: Readonly<Record<string, WireValue>>;
}

/** An attribute write (Fan Control's FanMode and PercentSetting): the one argument is the written value. */
export interface WriteCommandDefinition<V extends string = string> extends CommandDefinitionBase<V> {
  kind: 'writeAttribute';
  write: AttributeSource;
}

/** A command the profile offers. Only these typed commands can be executed, never raw cluster or command IDs. */
export type CommandDefinition<V extends string = string> = InvokeCommandDefinition<V> | WriteCommandDefinition<V>;

/** Commands and arguments drawn together, in order, with the value that shows their current state. */
export interface ControlGroup<V extends string = string> {
  key: string;
  labelKey: string;
  commands: readonly string[];
  reflects?: V;
}

/** A variant label picked by device type. The device type never decides whether a profile matches. */
export interface VariantDefinition {
  key: string;
  labelKey: string;
  deviceTypes: readonly number[];
}

/**
 * `non_safety`: convenience switching, never a machine-safety authorization. `physical_security`: it opens or closes
 * something that protects people or property (a door lock).
 */
export type SafetyClass = 'non_safety' | 'physical_security';

/** The warning shown with a profile's controls on the device page and in the flow node. */
export type ProfileWarning = 'nonSafety' | 'physicalSecurity';

export interface ProfileDefinition<V extends string = string> {
  key: ProfileKey;
  group: ProfileGroup;
  labelKey: string;
  descriptionKey: string;
  /** Server clusters the endpoint must have (all of them), and at least one of `anyOf` when it is not empty. */
  clusters: { required: readonly ClusterName[]; anyOf: readonly ClusterName[] };
  /** Feature bits of a required cluster that must be set for the profile to match (Power Source `battery`). */
  requiredFeatures?: { cluster: ClusterName; features: readonly string[] };
  /** Feature bits this profile reads, by cluster. Other bits are ignored. */
  understoodFeatures: Partial<Record<ClusterName, readonly string[]>>;
  /** Variant labels by device type (a hint only). */
  variants: readonly VariantDefinition[];
  /** Device types that give the clusters another meaning: such an endpoint does not match (a leak is not a contact). */
  excludedDeviceTypes?: readonly number[];
  /** The endpoint must list one of these device types: the same cluster means a leak, rain or frost by device type. */
  requiredDeviceTypes?: readonly number[];
  values: readonly ValueDefinition<V>[];
  /** The value shown first and used as the profile's main value. */
  primaryValue: NoInfer<V>;
  commands: readonly CommandDefinition<NoInfer<V>>[];
  /** The order and grouping of the controls; commands in no group follow, one group each. */
  controlGroups?: readonly ControlGroup<NoInfer<V>>[];
  safetyClass: SafetyClass;
  warning?: ProfileWarning;
  /** How long a command waits for the device to answer (a sleepy Thread lock answers late). Never retried. */
  commandTimeoutMs?: number;
  /** Texts for command outcomes that mean something specific for this profile (a rejected lock is "blocked"). */
  outcomeLabels?: Readonly<Partial<Record<'rejected', string>>>;
}

/**
 * Declares a profile. The value keys it lists are the only ones its primary value, effects, reflected values and
 * constraint references may name: a wrong value key does not compile.
 */
export const defineProfile = <const V extends string>(definition: ProfileDefinition<V>): ProfileDefinition =>
  definition as unknown as ProfileDefinition;
