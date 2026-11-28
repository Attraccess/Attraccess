import type { SparkplugMetric } from '../sparkplug/sparkplug-codec';
import type { MetricSet } from '../snapshot/scada-snapshot.types';

export type DeviceChange =
  | { kind: 'birth'; metrics: SparkplugMetric[] }
  | { kind: 'death' }
  /** The metric set changed: the device dies and is born again, so no message carries a metric its birth lacks. */
  | { kind: 'rebirth'; metrics: SparkplugMetric[] }
  | { kind: 'data'; metrics: SparkplugMetric[] }
  | { kind: 'none' };

export function sameMetricSet(a: MetricSet, b: MetricSet): boolean {
  return a.size === b.size && [...a].every(([name, metric]) => b.get(name)?.type === metric.type);
}

export const changedMetrics = (published: MetricSet, next: MetricSet): SparkplugMetric[] =>
  [...next.values()].filter((metric) => published.get(metric.name)?.value !== metric.value);

export function diffDevice(published: MetricSet | undefined, next: MetricSet | null): DeviceChange {
  if (!next) return published ? { kind: 'death' } : { kind: 'none' };
  if (!published) return { kind: 'birth', metrics: [...next.values()] };
  if (!sameMetricSet(published, next)) return { kind: 'rebirth', metrics: [...next.values()] };
  const changed = changedMetrics(published, next);
  return changed.length ? { kind: 'data', metrics: changed } : { kind: 'none' };
}
