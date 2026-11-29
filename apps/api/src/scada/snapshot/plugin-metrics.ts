import { ScadaPersonalData, type ScadaPluginDataRecord } from '@attraccess/application-models';
import type { MetricWriter, ScadaPublishOptions } from './metric-writer';

export interface ScadaPluginContributor {
  pluginName: string;
  hasPersonalMetrics: boolean;
}

/**
 * Whether each contributing plugin is published: the operator's choice, else on unless the plugin has personal
 * metrics on any of its targets. Decided per plugin over all its records, so a plugin is either in or out.
 */
export function effectivePluginCategories(
  chosen: Record<string, boolean>,
  contributors: ScadaPluginContributor[],
): Record<string, boolean> {
  const effective = { ...chosen };
  for (const { pluginName, hasPersonalMetrics } of contributors) {
    effective[pluginName] ??= !hasPersonalMetrics;
  }
  return effective;
}

/** A plugin without a resolved entry (it began contributing just now) is judged by this record alone. */
export const pluginIncluded = (record: ScadaPluginDataRecord, options: ScadaPublishOptions): boolean =>
  options.pluginCategories[record.pluginName] ?? !record.metrics.some((metric) => metric.personal);

/** Adds what plugins declared for a device. A declared metric without a value yet is published as null. */
export function addPluginMetrics(
  writer: MetricWriter,
  records: ScadaPluginDataRecord[],
  options: ScadaPublishOptions,
  metricName: (pluginName: string, name: string) => string,
): void {
  for (const record of [...records].sort((a, b) => a.pluginName.localeCompare(b.pluginName))) {
    for (const metric of publishedPluginMetrics(record, options)) {
      writer.add(metricName(record.pluginName, metric.name), metric.type, record.values[metric.name] ?? null);
    }
  }
}

/** The metrics of a record that go into the feed under these settings. */
export function publishedPluginMetrics(
  record: ScadaPluginDataRecord,
  options: ScadaPublishOptions,
): ScadaPluginDataRecord['metrics'] {
  if (!pluginIncluded(record, options)) return [];
  // The host cannot pseudonymize a plugin's value: personal metrics are all or nothing.
  return record.metrics.filter((metric) => !metric.personal || options.personalData !== ScadaPersonalData.OFF);
}
