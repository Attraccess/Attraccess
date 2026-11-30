import type { ScadaFeedRecord, ScadaMetricValue, ScadaPluginDataRecord } from '@attraccess/application-models';
import type { PluginScadaFeed } from '@attraccess/plugins-backend-sdk';

/** One feed in one version: the personal values a plugin writes for that feed hold only for that version. */
export type ScadaPluginFeedRef = Pick<PluginScadaFeed, 'id' | 'version'>;

/**
 * An enabled feed with personal data, as read for a personal write. The write lands only while the feed is still so:
 * not after the feed was deleted, switched off or set to Off, and never over the values of a newer version.
 */
export interface ScadaPluginFeedSeen
  extends ScadaPluginFeedRef, Pick<ScadaFeedRecord, 'personalData' | 'personalDataRevision' | 'pseudonymSecret'> {}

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
  /**
   * Like `mergeValues`, for the values written for one feed; those of another version of it are dropped. Writes
   * nothing unless the feed is still as `feed` saw it (see {@link ScadaPluginFeedSeen}).
   */
  mergeFeedValues(
    pluginName: string,
    target: ScadaPluginDataTarget,
    feed: ScadaPluginFeedSeen,
    values: Record<string, ScadaMetricValue>,
  ): Promise<void>;
  /** Drops what plugins wrote for this feed under another version than `feed.version`: they no longer count. */
  deleteFeedValuesOf(feed: ScadaPluginFeedRef): Promise<void>;
  /** Drops what plugins wrote for the feed of this MQTT server if the server is gone. Nothing to do otherwise. */
  deleteFeedValuesOfDeletedServer(mqttServerId: number): Promise<void>;
  /** Drops what plugins wrote for feeds that are gone with their MQTT server. Reads every record. */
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
