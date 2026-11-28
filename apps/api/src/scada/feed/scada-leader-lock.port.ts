export interface ScadaLeaderLease {
  release(): Promise<void>;
}

/** Cluster-wide: exactly one API instance publishes a feed. */
export interface ScadaLeaderLock {
  /**
   * Never waits: null while another instance leads. `onLost` runs once when the lease ends without a release (the
   * database connection that holds it dropped); the holder must stop publishing at once.
   */
  tryAcquire(mqttServerId: number, onLost: () => void): Promise<ScadaLeaderLease | null>;
}

export const SCADA_LEADER_LOCK = Symbol.for('attraccess.scada.leader-lock');
