import { ScadaPersonalData, type ScadaPluginDataRecord } from '@attraccess/application-models';
import type { ScadaPluginFeedRef } from '../plugin-data/scada-plugin-data-store.port';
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
      const values = metric.personal ? valuesForFeed(record, options.pluginFeed) : record.values;
      writer.add(metricName(record.pluginName, metric.name), metric.type, values[metric.name] ?? null);
    }
  }
}

/**
 * What the plugin wrote for this feed under its present setting. A value written for another feed, or before the
 * setting or the pseudonyms changed, may say more than this feed may publish.
 */
export function valuesForFeed(
  record: ScadaPluginDataRecord,
  feed: ScadaPluginFeedRef,
): ScadaPluginDataRecord['values'] {
  const written = record.feedValues[feed.id];
  return written?.version === feed.version ? written.values : {};
}

/** The metrics of a record that go into the feed under these settings. */
export function publishedPluginMetrics(
  record: ScadaPluginDataRecord,
  options: ScadaPublishOptions,
): ScadaPluginDataRecord['metrics'] {
  if (!pluginIncluded(record, options)) return [];
  return record.metrics.filter((metric) => !metric.personal || options.personalData !== ScadaPersonalData.OFF);
}
