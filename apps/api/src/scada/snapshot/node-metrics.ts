import { NODE_METRICS, REBIRTH_METRIC, SCADA_SCHEMA_VERSION } from '../catalogue/scada-catalogue';
import { MetricWriter, type ScadaPublishOptions } from './metric-writer';
import type { MetricSet } from './scada-snapshot.types';

export interface NodeMetricsInput {
  version: string;
  instanceUrl: string;
  resources: number;
  resourcesInUse: number;
  activeSessions: number;
  readersOnline: number;
  released: { granted: number; denied: number };
}

/** The edge node's metrics. `bdSeq` belongs to the connection and is added by the edge node session. */
export function nodeMetrics(input: NodeMetricsInput, options: ScadaPublishOptions): MetricSet {
  const writer = new MetricWriter(NODE_METRICS, options);
  writer.set(REBIRTH_METRIC, false);
  writer.set('Info/Version', input.version);
  writer.set('Info/SchemaVersion', SCADA_SCHEMA_VERSION);
  writer.set('Info/InstanceUrl', input.instanceUrl);
  writer.set('Stats/Resources', input.resources);
  writer.set('Stats/ResourcesInUse', input.resourcesInUse);
  writer.set('Stats/ActiveSessions', input.activeSessions);
  writer.set('Stats/ReadersOnline', input.readersOnline);
  writer.set('Release/GrantedCount', input.released.granted);
  writer.set('Release/DeniedCount', input.released.denied);
  return writer.metrics;
}
