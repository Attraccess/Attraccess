import type { DeviceValue } from '@attraccess/plugins-backend-sdk';
import type { TransactionContext } from '../../database/transaction-context';
import type { DeviceRef } from '../model/node-config';

/** A state with the value an action gave it; null when the action ended what another one had set. */
export type StateEffect = { state: string; value: DeviceValue | null };

/** One action a flow did on one part of a device, kept for the states it set. */
export interface DesiredStateEntry extends DeviceRef {
  /** Grows with every entry: for each state the newest one counts. */
  id: number;
  part: string;
  action: string;
  arguments: Record<string, unknown>;
  /** Null when nobody knew what the action sets, as when the device could not be looked up: found out when it is back. */
  effects: StateEffect[] | null;
  /** Only what the action switches off counts. */
  onlyOff: boolean;
  /** The device said no. Counts for nothing until the session ended. */
  refused: boolean;
  /** The device was told. */
  delivered: boolean;
  /** The session start or end that is still running and may be undone. */
  attemptId: string | null;
  /** The resource whose session or flow it was; of a session start or end always the one it is about. */
  resourceId: number | null;
}

export type NewDesiredState = Omit<DesiredStateEntry, 'id'>;

export interface DeviceSessionEnd {
  /**
   * A device failed the flow, which may have stopped before it came to other devices: of all that flows of the idle
   * resource set, only what they switched off still counts.
   */
  despiteFailure: boolean;
  /** The resource of the session. Null while other sessions run there: what was set for them still counts. */
  idleResourceId: number | null;
}

export const DEVICE_INTERRUPTION_MODES = ['restore', 'off', 'none'] as const;
/** `restore`: every remembered state. `off`: only what was switched off. `none`: nothing. */
export type DeviceInterruptionMode = (typeof DEVICE_INTERRUPTION_MODES)[number];

export interface LastRestore {
  at: string;
  results: { part: string; action: string; outcome: string }[];
}

export interface DeviceInterruptionRecord {
  mode: DeviceInterruptionMode;
  lastRestore: LastRestore | null;
}

export interface DesiredStateStore {
  /** Of one device or of all, oldest first, refused ones included. */
  entries(device?: DeviceRef): Promise<DesiredStateEntry[]>;
  /** Adds the entry and drops those it replaces. Does nothing when its attempt was undone meanwhile. */
  add(entry: NewDesiredState): Promise<void>;
  /** The device was told after all. */
  markDelivered(ids: readonly number[]): Promise<void>;
  remove(ids: readonly number[]): Promise<void>;
  /** Everything about a device that was deleted, its setting included. */
  forget(device: DeviceRef): Promise<void>;
  /** The session did not start or end: what its flows set counts no longer. */
  undoAttempt(attemptId: string, context?: TransactionContext): Promise<void>;
  /**
   * The session ended; before the attempt is deleted. Nothing may start without a session, so what a device refused to
   * switch off counts, and what flows had set is ended where a step of the end may have been to switch it off. Anything
   * else that was refused is as it was before.
   */
  settleEnd(attemptId: string, end: DeviceSessionEnd, context?: TransactionContext): Promise<void>;
  /** The devices of a provider with a setting or a last restore. */
  devicesWithInterruption(provider: string): Promise<DeviceRef[]>;
  interruption(device: DeviceRef): Promise<DeviceInterruptionRecord>;
  saveMode(device: DeviceRef, mode: DeviceInterruptionMode): Promise<void>;
  saveLastRestore(device: DeviceRef, lastRestore: LastRestore): Promise<void>;
}

export const DESIRED_STATE_STORE = Symbol.for('attraccess.devices.desired-state-store');
