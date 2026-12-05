// Types of the standard profile catalogue: typed, serializable configuration metadata for the device UI and, later,
// the Matter flow nodes (ATT-1006, ATT-1010). No functions: the normalizers live in the backend (`backend/profiles`),
// bound to these definitions by profile and value key.
import type { ClusterName } from './clusters';

/** The stable keys of the standard profiles. Never rename one: flows and stored rows will reference them. */
export const PROFILE_KEYS = [
  'onOff',
  'dimmable',
  'contact',
  'occupancy',
  'temperature',
  'humidity',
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

/** UCUM-style unit codes. A boolean or enum value has no unit. */
export type Unit = 'Cel' | '%' | 'W' | 'V' | 'A' | 'kWh';
export type ValueType = 'boolean' | 'number' | 'enum';

/**
 * How much a value matters to its profile when the device does not list its attribute. `required`: the profile cannot
 * work without it (unsupported). `expected`: the specification or a feature says it is there (partial). `optional`:
 * listed as missing only.
 */
export type Presence = 'required' | 'expected' | 'optional';

export type Constraints = { min?: number; max?: number; step?: number; enum?: readonly string[] };

export type AttributeSource = { cluster: ClusterName; attribute: string };

export interface ValueDefinition {
  key: string;
  type: ValueType;
  unit: Unit | null;
  labelKey: string;
  /** Where the value comes from; the first listed source whose cluster the endpoint has wins. Empty: derived. */
  sources: readonly AttributeSource[];
  presence: Presence;
  /** Feature bits of the source cluster that must all be set for the value to exist at all. */
  requiresFeatures?: readonly string[];
  /** Static constraints; a normalizer may narrow them with what the device reports (e.g. MinMeasuredValue). */
  constraints?: Constraints;
  /** Energy values only: a running counter, or the energy of one reporting period. */
  kind?: 'cumulative' | 'periodic';
  /** Read only to narrow the constraints of the profile's main value (a device's MinMeasuredValue); never shown. */
  role?: 'constraint';
}

export interface CommandArgument {
  name: string;
  type: 'integer' | 'number' | 'boolean';
  required: boolean;
  min?: number;
  max?: number;
  labelKey: string;
}

/** What a direct command does that needs an explicit confirmation. */
export type CommandConfirmation = 'unlock' | 'unbolt' | 'power-on';

/** A command the profile offers. Only these typed commands can be executed, never raw cluster or command IDs. */
export interface CommandDefinition {
  id: string;
  /** The specification's command name. */
  name: string;
  labelKey: string;
  cluster: ClusterName;
  commandId: number;
  args: readonly CommandArgument[];
  /** A feature of the cluster that makes the device refuse the command (On/Off `offOnly` refuses On and Toggle). */
  excludedByFeature?: string;
  /** A direct command needs an explicit confirmation (see `requiresConfirmation`). Flows do not use this. */
  confirmation?: CommandConfirmation;
}

/** A variant label picked by device type. The device type never decides whether a profile matches. */
export interface VariantDefinition {
  key: string;
  labelKey: string;
  deviceTypes: readonly number[];
}

/** Only non-safety profiles exist so far: a generic On/Off is never a machine-safety authorization. */
export type SafetyClass = 'non_safety';

export interface ProfileDefinition {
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
  values: readonly ValueDefinition[];
  /** The value shown first and used as the profile's main value. */
  primaryValue: string;
  commands: readonly CommandDefinition[];
  safetyClass: SafetyClass;
}
