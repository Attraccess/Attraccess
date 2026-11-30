import { ReleaseOutcome, ScadaPersonalData, type ReleaseDecisionCounterRecord } from '@attraccess/application-models';
import { allCategories } from '../config/scada-feed-defaults';
import type { ScadaPublishOptions } from './metric-writer';
import type { ResourceMetricsInput } from './resource-metrics';
import type { ScadaResourceRow } from './scada-snapshot-store.port';

export const options = (changes: Partial<ScadaPublishOptions> = {}): ScadaPublishOptions => ({
  categories: allCategories(),
  pluginCategories: {},
  personalData: ScadaPersonalData.OFF,
  pluginFeed: { id: 1, version: 'v1' },
  ...changes,
});

export const resourceRow = (changes: Partial<ScadaResourceRow> = {}): ScadaResourceRow => ({
  id: 7,
  name: 'Laser',
  activeSessions: [],
  lastSession: null,
  unhealthyReasons: null,
  operating: false,
  maintenance: null,
  openMaintenanceRequests: 0,
  meters: [],
  lastSessionConsumption: {},
  ...changes,
});

export const counter = (changes: Partial<ReleaseDecisionCounterRecord>): ReleaseDecisionCounterRecord => ({
  resourceId: 7,
  outcome: ReleaseOutcome.DENIED,
  reason: 'in_use',
  count: 1,
  lastAt: new Date('2026-01-01T10:00:00Z'),
  lastUserId: null,
  ...changes,
});

export const resourceInput = (changes: Partial<ResourceMetricsInput> = {}): ResourceMetricsInput => ({
  row: resourceRow(),
  counters: [],
  sessionConsumption: new Map(),
  readers: { total: 0, online: 0 },
  pluginData: [],
  person: () => '',
  ...changes,
});
