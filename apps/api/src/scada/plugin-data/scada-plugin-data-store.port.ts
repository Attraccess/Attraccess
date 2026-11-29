import type { ScadaMetricValue, ScadaPluginDataRecord } from '@attraccess/application-models';

export interface ScadaPluginDataTarget {
  resourceId: number | null;
  deviceKey: string | null;
}

export interface ScadaPluginDataStore {
  /** Every record, or those of the given resources, of plugins' own devices, or of one plugin. */
  list(filter?: {
    resourceIds?: number[];
    devicesOnly?: boolean;
    pluginName?: string;
  }): Promise<ScadaPluginDataRecord[]>;
  find(pluginName: string, target: ScadaPluginDataTarget): Promise<ScadaPluginDataRecord | null>;
  /** How many targets the plugin has declared. */
  countTargets(pluginName: string): Promise<number>;
  /** Creates or replaces the record of the plugin and target. False when the resource does not exist. */
  save(record: ScadaPluginDataRecord): Promise<boolean>;
  /** Writes these values and keeps the others, in one statement, so writes of several instances never lose a key. */
  mergeValues(
    pluginName: string,
    target: ScadaPluginDataTarget,
    values: Record<string, ScadaMetricValue>,
  ): Promise<void>;
  /** Like `mergeValues`, for the values written for one feed; those of another version of it are dropped. */
  mergeFeedValues(
    pluginName: string,
    target: ScadaPluginDataTarget,
    feed: { id: number; version: string },
    values: Record<string, ScadaMetricValue>,
  ): Promise<void>;
  /** Drops what plugins wrote for feeds that are gone with their MQTT server. */
  deleteFeedValuesWithoutFeed(): Promise<void>;
  /** Whether the resource exists and is not deleted. */
  resourceExists(resourceId: number): Promise<boolean>;
  /** Which plugins contribute metrics, and whether any of theirs are personal. */
  contributors(): Promise<{ pluginName: string; hasPersonalMetrics: boolean }[]>;
  /** True when there was something to delete. */
  delete(pluginName: string, target: ScadaPluginDataTarget): Promise<boolean>;
  deleteAllOfPlugin(pluginName: string): Promise<void>;
  /** What every plugin declared on a resource. */
  deleteAllOfResource(resourceId: number): Promise<void>;
}

export const SCADA_PLUGIN_DATA_STORE = Symbol.for('attraccess.scada.plugin-data-store');
