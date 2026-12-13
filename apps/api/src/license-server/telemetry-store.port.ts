/** What the telemetry report counts from the database. Counts only: nothing here identifies a person. */
export interface TelemetryFacts {
  users: number;
  resources: number;
  readers: number;
  groups: number;
  usageSessions: number;
  usageMinutes: number;
  /** Cards seen by a reader during the day. */
  cardSignIns: number;
  /** Distinct users with a usage session during the day. */
  activeUsers: number;
}

export interface TelemetryStore {
  /** The totals of the day from `dayStart` (inclusive) to `dayEnd` (exclusive), and the current sizes. */
  readFacts(dayStart: Date, dayEnd: Date): Promise<TelemetryFacts>;
}

export const TELEMETRY_STORE = Symbol.for('attraccess.license-server.telemetry-store');
