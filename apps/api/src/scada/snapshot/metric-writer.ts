import {
  ScadaPersonalData,
  type ScadaCategories,
  type ScadaMetricType,
  type ScadaMetricValue,
} from '@attraccess/application-models';
import type { CatalogueMetric } from '../catalogue/scada-catalogue';
import type { ScadaPluginFeedRef } from '../plugin-data/scada-plugin-data-store.port';
import type { MetricSet } from './scada-snapshot.types';

export interface ScadaPublishOptions {
  categories: ScadaCategories;
  pluginCategories: Record<string, boolean>;
  personalData: ScadaPersonalData;
  /** Which values plugins wrote for personal metrics belong to this feed, in its present setting. */
  pluginFeed: ScadaPluginFeedRef;
}

/** Collects the metrics of one device, leaving out what the feed's categories and privacy setting exclude. */
export class MetricWriter {
  readonly metrics: MetricSet = new Map();

  constructor(
    private readonly catalogue: Record<string, CatalogueMetric>,
    private readonly options: ScadaPublishOptions,
  ) {}

  includes(entry: CatalogueMetric): boolean {
    if (entry.personal && this.options.personalData === ScadaPersonalData.OFF) return false;
    return entry.category === 'info' || this.options.categories[entry.category];
  }

  /** A catalogue metric; `params` fill the placeholders of its name (`Meter/<meterId>/Value`). */
  set(key: string, value: ScadaMetricValue, params: Record<string, string | number> = {}): void {
    const entry = this.catalogue[key];
    if (!entry) throw new Error(`Metric ${key} is not in the SCADA catalogue`);
    if (!this.includes(entry)) return;
    const name = key.replace(/<(\w+)>/g, (placeholder, param: string) => String(params[param] ?? placeholder));
    this.add(name, entry.type, value);
  }

  add(name: string, type: ScadaMetricType, value: ScadaMetricValue): void {
    this.metrics.set(name, { name, type, value });
  }
}
