import type { TransactionScope } from '../../database/unit-of-work';

export const PIN_EVENT_STORE = Symbol.for('attraccess.companion.pin-event-store');

/** `new`: it has its entry now. `foreign`: another device sent it. `over_limit`: too many within the last hour. */
export type PinEventResult = 'new' | 'known' | 'foreign' | 'over_limit';

/** How many events may be recorded within an hour. */
export interface PinEventLimits {
  perDevice: number;
  /** Of all devices: any app may register, so a limit per device alone would bound nothing. */
  total: number;
}

export interface PinEventStore {
  /**
   * Runs `record` for an event that was not recorded yet, in the transaction that also remembers the event: both take
   * place or neither, also when several API nodes get the same event at once. Rejects when `record` does.
   */
  recordOnce(
    event: { operationId: string; deviceId: number },
    limits: PinEventLimits,
    record: (scope: TransactionScope) => Promise<void>,
  ): Promise<PinEventResult>;
  forgetBefore(time: Date): Promise<number>;
}
