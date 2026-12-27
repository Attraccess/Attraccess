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
   * The session ended as usual, also after its flow went on although a device refused something; before the attempt is
   * deleted. What a device refused to switch off counts: nothing may start without a session. So does a refused step of
   * which nobody knows what it sets. The rest that was refused is as it was before.
   */
  settleEnd(attemptId: string, context?: TransactionContext): Promise<void>;
  /**
   * The session ended although a device failed; before the attempt is deleted. What a device refused counts. The flow
   * may have stopped before it came to other devices, so of what flows of `idleResourceId` set, which is null while
   * other sessions run there, only what they switched off still counts: nothing may start without a session.
   */
  settleFailedEnd(attemptId: string, idleResourceId: number | null, context?: TransactionContext): Promise<void>;
  /** The devices of a provider with a setting or a last restore. */
  devicesWithInterruption(provider: string): Promise<DeviceRef[]>;
  interruption(device: DeviceRef): Promise<DeviceInterruptionRecord>;
  saveMode(device: DeviceRef, mode: DeviceInterruptionMode): Promise<void>;
  saveLastRestore(device: DeviceRef, lastRestore: LastRestore): Promise<void>;
}

export const DESIRED_STATE_STORE = Symbol.for('attraccess.devices.desired-state-store');
