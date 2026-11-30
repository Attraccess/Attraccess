import type { UsageSessionEndReason } from '@attraccess/application-models';

export interface ScadaSessionRow {
  /** The session's id: its first usage record, which a project switch keeps. */
  id: number;
  /** The usage record the session runs on now. */
  usageId: number;
  userId: number | null;
  startTime: Date;
  projectId: number | null;
  projectName: string | null;
  supervised: boolean;
  /** Per meter id: what the records a project switch closed consumed, in billionths. */
  earlierConsumption: Record<number, string>;
}

/** A whole session that ended: `id` and `startTime` are the first part's, the rest the last part's. */
export interface ScadaEndedSessionRow {
  id: number;
  userId: number | null;
  startTime: Date;
  endTime: Date;
  projectId: number | null;
  projectName: string | null;
  endReason: UsageSessionEndReason | null;
}

/** Everything the database knows about one resource's current state. */
export interface ScadaResourceRow {
  id: number;
  name: string;
  /** Published sessions that still run, newest start first. */
  activeSessions: ScadaSessionRow[];
  lastSession: ScadaEndedSessionRow | null;
  /** The reasons of the unhealthy health entries; null while the resource is healthy. */
  unhealthyReasons: string[] | null;
  operating: boolean;
  /** The maintenance that runs now, the longest running one first. */
  maintenance: { reason: string | null; since: Date; scheduled: boolean } | null;
  openMaintenanceRequests: number;
  /** Meters that are not archived. Values are fixed-point billionths. */
  meters: { id: number; name: string; lifetimeValue: string; observedAt: Date | null }[];
  /** Per meter id: what the last ended session consumed, in billionths. */
  lastSessionConsumption: Record<number, string>;
}

export interface ScadaReaderRow {
  /** `attractap` readers report presence; core does not know whether a plugin's reader is reachable. */
  kind: 'attractap' | 'plugin';
  id: number;
  name: string;
  lastConnection: Date | null;
  firmwareVersion: string | null;
  /** The resources the reader serves that are not deleted. */
  resourceIds: number[];
}

export interface ScadaUserName {
  username: string;
  firstName: string | null;
  lastName: string | null;
}

export interface ScadaSnapshotStore {
  /** The resources that are not deleted, all of them or those of `ids`. */
  resources(ids?: number[]): Promise<ScadaResourceRow[]>;
  readers(): Promise<ScadaReaderRow[]>;
  stats(): Promise<{ resources: number; resourcesInUse: number; activeSessions: number }>;
  userNames(ids: number[]): Promise<Map<number, ScadaUserName>>;
}

export const SCADA_SNAPSHOT_STORE = Symbol.for('attraccess.scada.snapshot-store');
