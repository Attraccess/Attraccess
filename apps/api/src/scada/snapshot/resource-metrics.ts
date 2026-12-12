import {
  RELEASE_DENIAL_REASONS,
  ReleaseOutcome,
  type ReleaseDecisionCounterRecord,
  type ScadaPluginDataRecord,
} from '@attraccess/application-models';
import {
  denialCountMetric,
  RESOURCE_METRICS,
  RESOURCE_STATUS_CODES,
  type ScadaResourceStatus,
} from '../catalogue/scada-catalogue';
import { MetricWriter, type ScadaPublishOptions } from './metric-writer';
import { addPluginMetrics, publishedPluginMetrics } from './plugin-metrics';
import type { ScadaResourceRow } from './scada-snapshot-store.port';
import type { MetricSet } from './scada-snapshot.types';
import { readableMaintenanceReason } from '../../resources/maintenances/maintenance-reason-text';
import { deriveResourceStatus } from '../../resources/status/resource-status';

export interface ResourceMetricsInput {
  row: ScadaResourceRow;
  counters: ReleaseDecisionCounterRecord[];
  /** Per meter id: the consumption of the newest running session so far. */
  sessionConsumption: Map<number, number>;
  readers: { total: number; online: number };
  pluginData: ScadaPluginDataRecord[];
  /** The published form of a user, following the feed's privacy setting. */
  person: (userId: number | null) => string;
  /** Told about a plugin metric name several plugins arrive at; none of them is published. */
  onNameConflict?: (name: string, pluginNames: string[]) => void;
}

const BILLIONTHS = 1_000_000_000;
export const meterNumber = (billionths: string): number => Number(billionths) / BILLIONTHS;

/** A running part's consumption plus what the parts before a project switch consumed, without floating point noise. */
export const withEarlierConsumption = (running: string, earlierBillionths = '0'): number =>
  Math.round(Number(running) * BILLIONTHS + Number(earlierBillionths)) / BILLIONTHS;

export function resourceStatus(row: ScadaResourceRow): ScadaResourceStatus {
  return deriveResourceStatus({
    inMaintenance: Boolean(row.maintenance),
    outOfOrder: Boolean(row.unhealthyReasons),
    activeSessionCount: row.activeSessions.length,
  });
}

function writeState(writer: MetricWriter, row: ScadaResourceRow): void {
  const status = resourceStatus(row);
  writer.set('State/Status', status);
  writer.set('State/StatusCode', RESOURCE_STATUS_CODES[status]);
  writer.set('State/InUse', row.activeSessions.length > 0);
  writer.set('State/OutOfOrder', row.unhealthyReasons !== null);
  writer.set('State/InMaintenance', row.maintenance !== null);
  writer.set('State/Operating', row.operating);
  writer.set('Health/Reason', (row.unhealthyReasons ?? []).filter(Boolean).join('; '));
}

function writeSessions(writer: MetricWriter, { row, person }: ResourceMetricsInput): void {
  const [current] = row.activeSessions;
  writer.set('Session/Active', Boolean(current));
  writer.set('Session/ActiveCount', row.activeSessions.length);
  writer.set('Session/Id', current?.id ?? null);
  writer.set('Session/StartedAt', current?.startTime.getTime() ?? null);
  writer.set('Session/ProjectId', current?.projectId ?? 0);
  writer.set('Session/ProjectName', current?.projectName ?? '');
  writer.set('Session/Supervised', current?.supervised ?? false);
  writer.set('Session/User', person(current?.userId ?? null));

  const last = row.lastSession;
  writer.set('LastSession/Id', last?.id ?? null);
  writer.set('LastSession/EndedAt', last?.endTime.getTime() ?? null);
  writer.set(
    'LastSession/DurationSeconds',
    last ? Math.max(0, Math.floor((last.endTime.getTime() - last.startTime.getTime()) / 1000)) : null,
  );
  writer.set('LastSession/ProjectId', last?.projectId ?? 0);
  writer.set('LastSession/ProjectName', last?.projectName ?? '');
  writer.set('LastSession/EndReason', last?.endReason ?? '');
  writer.set('LastSession/User', person(last?.userId ?? null));
}

function writeDecisions(writer: MetricWriter, input: ResourceMetricsInput, includeUser: boolean): void {
  const { counters, person } = input;
  const [latest] = [...counters].sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
  const sum = (outcome: ReleaseOutcome) =>
    counters.filter((counter) => counter.outcome === outcome).reduce((total, counter) => total + counter.count, 0);
  writer.set('Release/LastDecision', latest?.outcome ?? '');
  writer.set('Release/LastReason', latest?.reason ?? '');
  writer.set('Release/LastAt', latest?.lastAt.getTime() ?? null);
  writer.set('Release/GrantedCount', sum(ReleaseOutcome.GRANTED));
  writer.set('Release/DeniedCount', sum(ReleaseOutcome.DENIED));
  for (const reason of RELEASE_DENIAL_REASONS) {
    const counted = counters.find((counter) => counter.reason === reason);
    writer.set(denialCountMetric(reason), counted?.count ?? 0);
  }
  if (includeUser) writer.set('Release/LastUser', person(latest?.lastUserId ?? null));
}

function writeMeters(writer: MetricWriter, { row, sessionConsumption }: ResourceMetricsInput): void {
  for (const meter of row.meters) {
    const params = { meterId: meter.id };
    const last = row.lastSessionConsumption[meter.id];
    writer.set('Meter/<meterId>/Name', meter.name, params);
    writer.set('Meter/<meterId>/Value', meterNumber(meter.lifetimeValue), params);
    writer.set('Meter/<meterId>/ObservedAt', meter.observedAt?.getTime() ?? null, params);
    writer.set('Meter/<meterId>/SessionConsumption', sessionConsumption.get(meter.id) ?? null, params);
    writer.set('LastSession/Meter/<meterId>/Consumption', last === undefined ? null : meterNumber(last), params);
  }
}

const pluginMetricName = (pluginName: string, name: string) => `Plugins/${pluginName}/${name}`;

/**
 * What plugins declared for the resource. Plugin names may contain `/` (`@acme/x` with `y`, and `@acme` with `x/y`):
 * a name two plugins arrive at would let one replace the other's value, so neither is published.
 */
function writePluginMetrics(writer: MetricWriter, input: ResourceMetricsInput, options: ScadaPublishOptions): void {
  const owners = new Map<string, Set<string>>();
  // Only what would be published: a plugin that is off blocks nobody.
  for (const record of input.pluginData) {
    for (const metric of publishedPluginMetrics(record, options)) {
      const name = pluginMetricName(record.pluginName, metric.name);
      owners.set(name, (owners.get(name) ?? new Set()).add(record.pluginName));
    }
  }
  const conflicts = new Set<string>();
  for (const [name, pluginNames] of owners) {
    if (pluginNames.size < 2) continue;
    conflicts.add(name);
    input.onNameConflict?.(name, [...pluginNames].sort());
  }
  const declared = new MetricWriter({}, options);
  addPluginMetrics(declared, input.pluginData, options, pluginMetricName);
  for (const [name, metric] of declared.metrics) {
    if (!conflicts.has(name)) writer.add(name, metric.type, metric.value);
  }
}

function writeMaintenance(writer: MetricWriter, row: ScadaResourceRow): void {
  writer.set('Maintenance/Active', row.maintenance !== null);
  writer.set('Maintenance/Reason', readableMaintenanceReason(row.maintenance?.reason ?? ''));
  writer.set('Maintenance/Since', row.maintenance?.since.getTime() ?? null);
  writer.set('Maintenance/Due', row.maintenance?.scheduled ?? false);
  writer.set('Maintenance/OpenRequests', row.openMaintenanceRequests);
}

/** The metrics of one `resource-<id>` device. */
export function resourceMetrics(input: ResourceMetricsInput, options: ScadaPublishOptions): MetricSet {
  const { row } = input;
  const writer = new MetricWriter(RESOURCE_METRICS, options);
  writer.set('Info/Name', row.name);
  writer.set('Info/Id', row.id);
  writeState(writer, row);
  writeSessions(writer, input);
  // The last user of a release is session data too.
  writeDecisions(writer, input, options.categories.usageSessions);
  writeMeters(writer, input);
  writeMaintenance(writer, row);
  writer.set('Readers/Total', input.readers.total);
  writer.set('Readers/Online', input.readers.online);
  writePluginMetrics(writer, input, options);
  return writer.metrics;
}
