import {
  RELEASE_DENIAL_REASONS,
  type ReleaseDenialReason,
  type ScadaCategory,
  type ScadaMetricType,
} from '@attraccess/application-models';
import type { ResourceStatus } from '../../resources/status/resource-status';

/**
 * The metric catalogue of the SCADA feed. Names and types are a public contract that SCADA projects are built on:
 * a metric is never renamed or retyped. New metrics may be added; removing one needs a major version and a
 * documented deprecation. `scada-catalogue.spec.ts` fails on any change, and `docs/en|de/.../sparkplug-b.md` lists
 * every entry.
 */
export const SCADA_SCHEMA_VERSION = 1;

/** `info` metrics are part of every birth; the others belong to a switchable category. */
export type ScadaMetricCategory = ScadaCategory | 'info';

export interface CatalogueMetric {
  type: ScadaMetricType;
  category: ScadaMetricCategory;
  /** Only published while the feed publishes personal data. */
  personal?: true;
  writable?: true;
}

const metric = (
  type: ScadaMetricType,
  category: ScadaMetricCategory,
  flags: Pick<CatalogueMetric, 'personal' | 'writable'> = {},
): CatalogueMetric => ({ type, category, ...flags });

export const BD_SEQ_METRIC = 'bdSeq';
export const REBIRTH_METRIC = 'Node Control/Rebirth';

export const NODE_METRICS = {
  [BD_SEQ_METRIC]: metric('Int64', 'info'),
  [REBIRTH_METRIC]: metric('Boolean', 'info', { writable: true }),
  'Info/Version': metric('String', 'info'),
  'Info/SchemaVersion': metric('Int32', 'info'),
  'Info/InstanceUrl': metric('String', 'info'),
  'Stats/Resources': metric('Int32', 'info'),
  'Stats/ResourcesInUse': metric('Int32', 'info'),
  'Stats/ActiveSessions': metric('Int32', 'info'),
  'Stats/ReadersOnline': metric('Int32', 'info'),
  'Release/GrantedCount': metric('UInt64', 'releaseDecisions'),
  'Release/DeniedCount': metric('UInt64', 'releaseDecisions'),
};

/** `no_introduction` → `Release/Denied/NoIntroductionCount`. */
export const denialCountMetric = (reason: ReleaseDenialReason): string =>
  `Release/Denied/${reason.replace(/(^|_)([a-z])/g, (_match, _separator, letter: string) => letter.toUpperCase())}Count`;

export const RESOURCE_METRICS = {
  'Info/Name': metric('String', 'info'),
  'Info/Id': metric('Int64', 'info'),

  'State/Status': metric('String', 'resourceState'),
  'State/StatusCode': metric('Int32', 'resourceState'),
  'State/InUse': metric('Boolean', 'resourceState'),
  'State/OutOfOrder': metric('Boolean', 'resourceState'),
  'State/InMaintenance': metric('Boolean', 'resourceState'),
  'State/Operating': metric('Boolean', 'resourceState'),
  'Health/Reason': metric('String', 'resourceState'),

  'Session/Active': metric('Boolean', 'usageSessions'),
  'Session/ActiveCount': metric('Int32', 'usageSessions'),
  'Session/Id': metric('Int64', 'usageSessions'),
  'Session/StartedAt': metric('DateTime', 'usageSessions'),
  'Session/ProjectId': metric('Int64', 'usageSessions'),
  'Session/ProjectName': metric('String', 'usageSessions'),
  'Session/Supervised': metric('Boolean', 'usageSessions'),
  'LastSession/Id': metric('Int64', 'usageSessions'),
  'LastSession/EndedAt': metric('DateTime', 'usageSessions'),
  'LastSession/DurationSeconds': metric('Int64', 'usageSessions'),
  'LastSession/ProjectId': metric('Int64', 'usageSessions'),
  'LastSession/ProjectName': metric('String', 'usageSessions'),
  'LastSession/EndReason': metric('String', 'usageSessions'),
  'Session/User': metric('String', 'usageSessions', { personal: true }),
  'LastSession/User': metric('String', 'usageSessions', { personal: true }),

  'Release/LastDecision': metric('String', 'releaseDecisions'),
  'Release/LastReason': metric('String', 'releaseDecisions'),
  'Release/LastAt': metric('DateTime', 'releaseDecisions'),
  'Release/GrantedCount': metric('UInt64', 'releaseDecisions'),
  'Release/DeniedCount': metric('UInt64', 'releaseDecisions'),
  ...Object.fromEntries(
    RELEASE_DENIAL_REASONS.map((reason) => [denialCountMetric(reason), metric('UInt64', 'releaseDecisions')]),
  ),
  /** Also needs the usage sessions category. */
  'Release/LastUser': metric('String', 'releaseDecisions', { personal: true }),

  'Meter/<meterId>/Name': metric('String', 'meters'),
  'Meter/<meterId>/Value': metric('Double', 'meters'),
  'Meter/<meterId>/ObservedAt': metric('DateTime', 'meters'),
  'Meter/<meterId>/SessionConsumption': metric('Double', 'meters'),
  'LastSession/Meter/<meterId>/Consumption': metric('Double', 'meters'),

  'Maintenance/Active': metric('Boolean', 'maintenance'),
  'Maintenance/Reason': metric('String', 'maintenance'),
  'Maintenance/Since': metric('DateTime', 'maintenance'),
  'Maintenance/Due': metric('Boolean', 'maintenance'),
  'Maintenance/OpenRequests': metric('Int32', 'maintenance'),

  'Readers/Total': metric('Int32', 'deviceHealth'),
  'Readers/Online': metric('Int32', 'deviceHealth'),
};

export const READER_METRICS = {
  'Info/Name': metric('String', 'deviceHealth'),
  Online: metric('Boolean', 'deviceHealth'),
  LastConnection: metric('DateTime', 'deviceHealth'),
  /** Only while the version is known. */
  FirmwareVersion: metric('String', 'deviceHealth'),
};

export const SCADA_CATALOGUE: Record<'node' | 'resource' | 'reader', Record<string, CatalogueMetric>> = {
  node: NODE_METRICS,
  resource: RESOURCE_METRICS,
  reader: READER_METRICS,
};

/** Published feed contract: the values and codes never change. */
export const RESOURCE_STATUS_CODES = { free: 0, in_use: 1, out_of_order: 2, maintenance: 3 } as const satisfies Record<
  ResourceStatus,
  number
>;
export type ScadaResourceStatus = ResourceStatus;
