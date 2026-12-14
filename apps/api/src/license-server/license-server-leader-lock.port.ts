export interface LicenseServerLeaderLease {
  release(): Promise<void>;
}

/** Cluster-wide: exactly one API node registers, syncs and reports telemetry. */
export interface LicenseServerLeaderLock {
  /**
   * Never waits: null while another node leads. `onLost` runs once when the lease ends without a release (the database
   * connection that holds it dropped); the holder must stop at once.
   */
  tryAcquire(onLost: () => void): Promise<LicenseServerLeaderLease | null>;
}

export const LICENSE_SERVER_LEADER_LOCK = Symbol.for('attraccess.license-server.leader-lock');
