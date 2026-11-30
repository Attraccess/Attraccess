import type { ScadaMetricValue, ScadaPluginMetricRecord } from '@attraccess/application-models';
import {
  PLUGIN_SCADA_DEVICE_KEY_PATTERN,
  PLUGIN_SCADA_LIMITS,
  PLUGIN_SCADA_METRIC_NAME_PATTERN,
  PLUGIN_SCADA_METRIC_TYPES,
  type PluginScadaFeed,
  type PluginScadaMetricDefinition,
  type PluginScadaTarget,
} from '@attraccess/plugins-backend-sdk';
import { BD_SEQ_METRIC, NODE_METRICS, REBIRTH_METRIC, RESOURCE_METRICS } from '../catalogue/scada-catalogue';
import type { ScadaPluginDataTarget, ScadaPluginFeedRef } from './scada-plugin-data-store.port';

const rootOf = (name: string) => name.split('/')[0].toLowerCase();

/** The namespaces of core metrics and of other plugins. */
const RESOURCE_RESERVED = new Set(
  [...Object.keys(NODE_METRICS), ...Object.keys(RESOURCE_METRICS), 'Plugins'].map(rootOf),
);
/** A plugin's own device names itself (`Info/Name`); only what Sparkplug and other plugins own is reserved there. */
const DEVICE_RESERVED = new Set(['plugins', rootOf(REBIRTH_METRIC), rootOf(BD_SEQ_METRIC)]);

/** The parts of a feed a plugin hands back that the host relies on. */
export function feedOf(feed: PluginScadaFeed): ScadaPluginFeedRef {
  const { id, version } = (feed ?? {}) as { id?: unknown; version?: unknown };
  if (!Number.isSafeInteger(id) || typeof version !== 'string') {
    throw new Error('SCADA feed is invalid: pass one that feeds() or watchFeeds() gave you');
  }
  return { id: id as number, version };
}

export function targetOf(target: PluginScadaTarget): ScadaPluginDataTarget {
  const { resourceId, deviceKey } = (target ?? {}) as { resourceId?: unknown; deviceKey?: unknown };
  if (resourceId !== undefined && deviceKey === undefined) {
    if (!Number.isSafeInteger(resourceId) || (resourceId as number) <= 0) {
      throw new Error(`SCADA target: resourceId ${JSON.stringify(resourceId)} is not a resource id`);
    }
    return { resourceId: resourceId as number, deviceKey: null };
  }
  if (typeof deviceKey === 'string' && resourceId === undefined && PLUGIN_SCADA_DEVICE_KEY_PATTERN.test(deviceKey)) {
    return { resourceId: null, deviceKey };
  }
  throw new Error(
    `SCADA target ${JSON.stringify(target)} is invalid: use { resourceId } or { deviceKey } matching ` +
      PLUGIN_SCADA_DEVICE_KEY_PATTERN.source,
  );
}

function metricName(name: unknown, target: ScadaPluginDataTarget): string {
  if (
    typeof name !== 'string' ||
    name.length > PLUGIN_SCADA_LIMITS.nameLength ||
    !PLUGIN_SCADA_METRIC_NAME_PATTERN.test(name)
  ) {
    throw new Error(
      `SCADA metric name ${JSON.stringify(name)} is invalid: at most ${PLUGIN_SCADA_LIMITS.nameLength} characters ` +
        `matching ${PLUGIN_SCADA_METRIC_NAME_PATTERN.source}`,
    );
  }
  const reserved = target.resourceId === null ? DEVICE_RESERVED : RESOURCE_RESERVED;
  if (reserved.has(rootOf(name))) {
    throw new Error(`SCADA metric name "${name}" is reserved for Attraccess or another plugin`);
  }
  return name;
}

function description(value: unknown, name: string): { en: string; de: string } {
  const { en, de } = (value ?? {}) as { en?: unknown; de?: unknown };
  for (const text of [en, de]) {
    if (typeof text !== 'string' || !text.trim() || text.length > PLUGIN_SCADA_LIMITS.descriptionLength) {
      throw new Error(`SCADA metric "${name}" needs an English and a German description`);
    }
  }
  return { en: en as string, de: de as string };
}

export function metricDefinitions(
  metrics: PluginScadaMetricDefinition[],
  target: ScadaPluginDataTarget,
): ScadaPluginMetricRecord[] {
  if (!Array.isArray(metrics) || metrics.length === 0 || metrics.length > PLUGIN_SCADA_LIMITS.metricsPerTarget) {
    throw new Error(`SCADA definitions need 1 to ${PLUGIN_SCADA_LIMITS.metricsPerTarget} metrics`);
  }
  const names = new Set<string>();
  return metrics.map((metric) => {
    const name = metricName(metric?.name, target);
    if (names.has(name)) throw new Error(`SCADA metric "${name}" is declared twice`);
    names.add(name);
    if (!PLUGIN_SCADA_METRIC_TYPES.includes(metric.type)) {
      throw new Error(`SCADA metric "${name}" has the unknown type ${JSON.stringify(metric.type)}`);
    }
    if (typeof metric.personal !== 'boolean') {
      throw new Error(`SCADA metric "${name}" must say whether it is personal`);
    }
    return { name, type: metric.type, personal: metric.personal, description: description(metric.description, name) };
  });
}

/** A new target is refused once the plugin has as many as the limit allows; one it already has can be redeclared. */
export function assertTargetAllowed(declared: number): void {
  if (declared >= PLUGIN_SCADA_LIMITS.targetsPerPlugin) {
    throw new Error(
      `A plugin can declare SCADA metrics for at most ${PLUGIN_SCADA_LIMITS.targetsPerPlugin} targets; remove ` +
        'targets it no longer needs first',
    );
  }
}

const INT32 = 2 ** 31;

const integer = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number | undefined =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : undefined;

const CONVERT: Record<ScadaPluginMetricRecord['type'], (value: unknown) => ScadaMetricValue | undefined> = {
  Boolean: (value) => (typeof value === 'boolean' ? value : undefined),
  Int32: (value) => integer(value, -INT32, INT32 - 1),
  Int64: (value) => integer(value, Number.MIN_SAFE_INTEGER),
  UInt64: (value) => integer(value, 0),
  Double: (value) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined),
  String: (value) =>
    typeof value === 'string' && value.length <= PLUGIN_SCADA_LIMITS.stringValueLength ? value : undefined,
  // `instanceof Date` fails for a date built in a plugin's own realm.
  DateTime: (value) =>
    integer(Object.prototype.toString.call(value) === '[object Date]' ? (value as Date).getTime() : value, 0),
};

/** The stored form of a value, or an error when it does not fit the metric's type. */
export function metricValue(metric: ScadaPluginMetricRecord, value: unknown): ScadaMetricValue {
  if (value === null) return null;
  const converted = CONVERT[metric.type](value);
  if (converted === undefined) throw new Error(`SCADA metric "${metric.name}" needs a ${metric.type} value`);
  return converted;
}
