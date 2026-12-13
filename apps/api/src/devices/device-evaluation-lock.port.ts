export interface DeviceEvaluationLease {
  release(): Promise<void>;
}

/** Cluster-wide: exactly one API instance starts flows from the devices of a provider. */
export interface DeviceEvaluationLock {
  /**
   * Never waits: null while another instance holds it. `onLost` runs once when the lease ends without a release (the
   * database connection that holds it dropped); the holder must stop starting flows at once.
   */
  tryAcquire(provider: string, onLost: () => void): Promise<DeviceEvaluationLease | null>;
}

export const DEVICE_EVALUATION_LOCK = Symbol.for('attraccess.devices.evaluation-lock');
