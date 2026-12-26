export type DeviceTurnKind =
  /** A flow action that sets a lasting state: one at a time. */
  | 'set'
  /** Any other flow action, such as a pulse: side by side with others, so a long one never holds up a switch-off. */
  | 'other'
  /** A restore: alone. */
  | 'restore';

export interface DeviceTurnLock {
  /** The turn among all API instances; null while another instance has one it cannot run beside. Never waits. */
  tryTake(key: string, kind: DeviceTurnKind): Promise<(() => Promise<void>) | null>;
}

export const DEVICE_TURN_LOCK = Symbol.for('attraccess.devices.turn-lock');
