/**
 * The plugin's own metrics in the SCADA feed, the Sparkplug B edge node of Attraccess (permission
 * `PUBLISH_SCADA_DATA`).
 *
 * A plugin first declares the metrics of a target with `define`, then sets their values with `set`. A target is a
 * resource, whose device carries them as `Plugins/<pluginName>/<name>`, or a device of the plugin's own,
 * `plugin-<pluginName>-<key>`, which carries them under their own names. A plugin cannot write core metrics or
 * another plugin's metrics.
 *
 * The host keeps definitions and values, so a birth or a rebirth never asks the plugin again; they survive a restart
 * until the plugin changes or removes them. The calls succeed whether or not any feed is enabled or licensed.
 *
 * Personal metrics follow each feed's _Personal data_ setting. There is one feed per MQTT server, and feeds can be set
 * differently, so the plugin writes a personal value once per feed, in the form that feed's setting asks for
 * (`watchFeeds`, `pseudonym`, `setPersonal`). A feed publishes only what was written for it under its present setting.
 */

export const PLUGIN_SCADA_METRIC_TYPES = [
  'Boolean',
  'Int32',
  'Int64',
  'UInt64',
  'Double',
  'String',
  'DateTime',
] as const;

export type PluginScadaMetricType = (typeof PLUGIN_SCADA_METRIC_TYPES)[number];

/**
 * A metric name: segments of letters, digits, spaces, `_`, `.` and `-`, each starting with a letter or digit,
 * separated by `/`. At most {@link PLUGIN_SCADA_LIMITS}`.nameLength` characters.
 */
export const PLUGIN_SCADA_METRIC_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _.-]*(\/[A-Za-z0-9][A-Za-z0-9 _.-]*)*$/;

/** A device key: 1 to 64 letters, digits, `_`, `.` and `-`, starting with a letter or digit. */
export const PLUGIN_SCADA_DEVICE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export const PLUGIN_SCADA_LIMITS = {
  nameLength: 128,
  metricsPerTarget: 100,
  descriptionLength: 500,
  stringValueLength: 1024,
  /** Targets (resources and devices of its own) one plugin can declare; a target it already has can be redeclared. */
  targetsPerPlugin: 1000,
} as const;

export type PluginScadaTarget = { resourceId: number } | { deviceKey: string };

/** A feed's _Personal data_ setting: no personal data, a pseudonym per person, or names. */
export type PluginScadaPersonalData = 'off' | 'pseudonym' | 'name';

/** An enabled feed, as far as personal values depend on it. */
export interface PluginScadaFeed {
  /** The ID of the feed's MQTT server. */
  id: number;
  personalData: PluginScadaPersonalData;
  /**
   * Changes whenever the values written for this feed stop being valid: with every change of the setting, also back
   * to an earlier one, when the feed is switched off and on again, and when the operator regenerates the feed's
   * pseudonyms. The values written under the earlier version are deleted then. Treat it as opaque.
   */
  version: string;
}

export interface PluginScadaMetricDefinition {
  name: string;
  type: PluginScadaMetricType;
  description: { en: string; de: string };
  /**
   * The value names or describes a person. Such a metric is written per feed with `setPersonal`, never with `set`,
   * and is only published while the feed publishes personal data. The host cannot check the value, so mark every
   * metric that could identify someone.
   */
  personal: boolean;
}

export interface PluginScadaDefinition {
  target: PluginScadaTarget;
  /** The target's complete set: a metric left out is removed, and the device is born again. */
  metrics: PluginScadaMetricDefinition[];
}

/** A `DateTime` takes a `Date` or UTC milliseconds. `null` publishes the metric without a value. */
export type PluginScadaValue = boolean | number | string | Date | null;

export interface PluginScadaContext {
  /**
   * Declares the metrics of a target. Declaring the same set again changes nothing; values of metrics that keep
   * their name, type and `personal` stay. A resource that does not exist is skipped. An invalid name, type or key
   * throws, and so does a new target beyond {@link PLUGIN_SCADA_LIMITS}`.targetsPerPlugin`.
   */
  define(definition: PluginScadaDefinition): Promise<void>;

  /**
   * Sets values of declared metrics that are not personal; the others keep theirs. A change reaches the feed as device
   * data. A resource that does not exist is skipped. A metric that was not declared or is personal, or a value that
   * does not fit its type, throws.
   */
  set(target: PluginScadaTarget, values: Record<string, PluginScadaValue>): Promise<void>;

  /** The enabled feeds. None while the license lacks the SCADA feed, or for a plugin that was uninstalled. */
  feeds(): Promise<PluginScadaFeed[]>;

  /**
   * Calls `listener` with the enabled feeds soon after this call, and again whenever they change: a feed is switched
   * on or off, its _Personal data_ setting changes, its pseudonyms are regenerated, or the license gains or loses the
   * SCADA feed (no feeds without it). Write the personal values of every feed again then. Runs on every API instance.
   * An error of the listener is logged. Returns the way to stop.
   * Call it from `onApplicationBootstrap` or later.
   */
  watchFeeds(listener: (feeds: PluginScadaFeed[]) => void | Promise<void>): () => void;

  /**
   * The code a `pseudonym` feed publishes instead of this user, the same as in Attraccess's own user metrics. Each
   * feed has its own codes. Null unless `feed` is still current and set to `pseudonym`.
   */
  pseudonym(feed: PluginScadaFeed, userId: number): Promise<string | null>;

  /**
   * Sets values of declared personal metrics for one feed, written the way `feed.personalData` asks: with
   * `pseudonym`, no name, and nothing else that identifies a person, except codes from `pseudonym()`. Until a value
   * is set for a feed under its present setting, the feed publishes the metric without a value. The call is checked
   * first, like `set`: an undeclared target or metric, a metric that is not personal or a wrong value type throws for
   * any feed (a resource that does not exist is skipped). A valid call for a feed that is off, disabled, unlicensed
   * or has changed since you got `feed` does nothing.
   */
  setPersonal(
    feed: PluginScadaFeed,
    target: PluginScadaTarget,
    values: Record<string, PluginScadaValue>,
  ): Promise<void>;

  /** Removes the target's metrics. A device of the plugin's own leaves the feed. */
  remove(target: PluginScadaTarget): Promise<void>;

  /** The targets this plugin has declared. Use it to remove what is gone after a restart. */
  list(): Promise<PluginScadaTarget[]>;
}
