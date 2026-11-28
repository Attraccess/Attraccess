import { ScadaPersonalData, type ScadaPluginDataRecord } from '@attraccess/application-models';
import type { MetricWriter, ScadaPublishOptions } from './metric-writer';

/** Adds what plugins declared for a device. A declared metric without a value yet is published as null. */
export function addPluginMetrics(
  writer: MetricWriter,
  records: ScadaPluginDataRecord[],
  options: ScadaPublishOptions,
  metricName: (pluginName: string, name: string) => string,
): void {
  for (const record of [...records].sort((a, b) => a.pluginName.localeCompare(b.pluginName))) {
    if (options.pluginCategories[record.pluginName] === false) continue;
    for (const metric of record.metrics) {
      // The host cannot pseudonymize a plugin's value: personal metrics are all or nothing.
      if (metric.personal && options.personalData === ScadaPersonalData.OFF) continue;
      writer.add(metricName(record.pluginName, metric.name), metric.type, record.values[metric.name] ?? null);
    }
  }
}
