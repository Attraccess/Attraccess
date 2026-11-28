import type { SparkplugMetric } from '../sparkplug/sparkplug-codec';

/** The metrics of the edge node or of one device, by name, in publishing order. */
export type MetricSet = Map<string, SparkplugMetric>;

/** What changed since the last publish; `all` re-reads everything. */
export interface ScadaDirty {
  all: boolean;
  resourceIds: Set<number>;
  /** Attractap readers whose presence changed. */
  readerIds: Set<number>;
  /** Plugin-owned devices changed. */
  pluginDevices: boolean;
}

export const emptyDirty = (): ScadaDirty => ({
  all: false,
  resourceIds: new Set(),
  readerIds: new Set(),
  pluginDevices: false,
});

export const isDirty = (dirty: ScadaDirty): boolean =>
  dirty.all || dirty.resourceIds.size > 0 || dirty.readerIds.size > 0 || dirty.pluginDevices;

export function mergeDirty(into: ScadaDirty, from: ScadaDirty): void {
  into.all ||= from.all;
  from.resourceIds.forEach((id) => into.resourceIds.add(id));
  from.readerIds.forEach((id) => into.readerIds.add(id));
  into.pluginDevices ||= from.pluginDevices;
}

export interface ScadaSnapshot {
  node: MetricSet;
  /** The devices that were read, by device id; null for one that no longer exists. */
  devices: Map<string, MetricSet | null>;
  /** Device id prefixes that were read completely: a published device with one, absent here, no longer exists. */
  completePrefixes: string[];
}

export interface ScadaSnapshotSource {
  /** Every device, for a birth. */
  full(): Promise<ScadaSnapshot>;
  partial(dirty: ScadaDirty): Promise<ScadaSnapshot>;
}
