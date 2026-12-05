/** The switchable data categories of a SCADA feed. Resource and node identity metrics are always published. */
export const SCADA_CATEGORIES = [
  'resourceState',
  'usageSessions',
  'releaseDecisions',
  'meters',
  'maintenance',
  'deviceHealth',
] as const;

export type ScadaCategory = (typeof SCADA_CATEGORIES)[number];
export type ScadaCategories = Record<ScadaCategory, boolean>;

export const SPARKPLUG_ID_MAX_LENGTH = 64;

/** A Sparkplug group, edge node or host id is a segment of an MQTT topic: no `+`, `/` or `#`, not only spaces. */
export const SPARKPLUG_ID_PATTERN = /^(?!\s*$)[^+/#\p{Cc}]{1,64}$/u;

export enum ScadaPersonalData {
  OFF = 'off',
  PSEUDONYM = 'pseudonym',
  NAME = 'name',
}

/** What the publishing instance last reported about its edge node. */
export type ScadaFeedConnectionState = 'connected' | 'waiting_for_host' | 'disconnected';

export interface ScadaFeedStatusRecord {
  state: ScadaFeedConnectionState;
  bdSeq: number | null;
  lastBirthAt: string | null;
  publishedDevices: number;
  messagesSent: number;
  lastError: string | null;
  /** The API instance that publishes the feed. */
  instanceId: string;
  /** When the instance wrote this; an old value means no instance publishes the feed any more. */
  updatedAt: string;
}

/** The SCADA feed of one MQTT server. The pseudonym secret is stored encrypted. */
export interface ScadaFeedRecord {
  mqttServerId: number;
  enabled: boolean;
  groupId: string;
  edgeNodeId: string;
  primaryHostId: string | null;
  categories: ScadaCategories;
  /** Per plugin name; a plugin without an entry is on, unless some of its metrics are personal. */
  pluginCategories: Record<string, boolean>;
  personalData: ScadaPersonalData;
  /** Raised by every change of `personalData` or `enabled`, so values plugins wrote before never count again. */
  personalDataRevision: number;
  /** After each birth, the current values go out once more as NDATA/DDATA, for hosts that ignore birth values. */
  publishValuesAfterBirth: boolean;
  pseudonymSecret: string;
  /** Birth/death sequence of the last connection; -1 before the first one. */
  bdSeq: number;
  /** Raised by every change of the settings, so the publisher restarts its session. */
  revision: number;
  status: ScadaFeedStatusRecord | null;
}

export type ScadaFeedSettings = Pick<
  ScadaFeedRecord,
  | 'enabled'
  | 'groupId'
  | 'edgeNodeId'
  | 'primaryHostId'
  | 'categories'
  | 'pluginCategories'
  | 'personalData'
  | 'publishValuesAfterBirth'
>;

/** Sparkplug B data types Attraccess and its plugins publish. */
export const SCADA_METRIC_TYPES = ['Boolean', 'Int32', 'Int64', 'UInt64', 'Double', 'String', 'DateTime'] as const;
export type ScadaMetricType = (typeof SCADA_METRIC_TYPES)[number];

/** A metric value as stored and published; DateTime values are UTC milliseconds. Null is published as `is_null`. */
export type ScadaMetricValue = boolean | number | string | null;

export interface ScadaPluginMetricRecord {
  name: string;
  type: ScadaMetricType;
  description: { en: string; de: string };
  personal: boolean;
}

/** What one plugin declared and set for one target: a resource or one of its own devices. */
export interface ScadaPluginDataRecord {
  pluginName: string;
  resourceId: number | null;
  deviceKey: string | null;
  metrics: ScadaPluginMetricRecord[];
  /** The values of the metrics that are not personal. */
  values: Record<string, ScadaMetricValue>;
  /** Per MQTT server id: the values of personal metrics, written for that feed. */
  feedValues: Record<string, ScadaPluginFeedValues>;
}

export interface ScadaPluginFeedValues {
  /** The feed version the plugin wrote them for; the feed publishes them only while it still has it. */
  version: string;
  values: Record<string, ScadaMetricValue>;
}
