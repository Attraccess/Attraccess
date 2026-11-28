import type { ScadaPluginDataRecord } from '@attraccess/application-models';
import { READER_METRICS } from '../catalogue/scada-catalogue';
import { MetricWriter, type ScadaPublishOptions } from './metric-writer';
import { addPluginMetrics } from './plugin-metrics';
import type { ScadaReaderRow } from './scada-snapshot-store.port';
import type { MetricSet } from './scada-snapshot.types';

/** The metrics of one reader device. `online` is null when core cannot know (plugin readers). */
export function readerMetrics(reader: ScadaReaderRow, online: boolean | null, options: ScadaPublishOptions): MetricSet {
  const writer = new MetricWriter(READER_METRICS, options);
  writer.set('Info/Name', reader.name);
  writer.set('Online', online);
  writer.set('LastConnection', reader.lastConnection?.getTime() ?? null);
  if (reader.firmwareVersion) writer.set('FirmwareVersion', reader.firmwareVersion);
  return writer.metrics;
}

/** A device a plugin owns carries only the plugin's own metrics, under the names the plugin gave them. */
export function pluginDeviceMetrics(record: ScadaPluginDataRecord, options: ScadaPublishOptions): MetricSet {
  const writer = new MetricWriter({}, options);
  addPluginMetrics(writer, [record], options, (_pluginName, name) => name);
  return writer.metrics;
}
