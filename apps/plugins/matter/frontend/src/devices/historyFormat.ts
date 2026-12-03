import type { TExists, TFunction } from '@attraccess/plugins-frontend-ui';
import type { HistoryEntry } from './api';

/** DoorLock LockOperationTypeEnum. */
const LOCK_OPERATIONS: Record<number, string> = { 0: 'lock', 1: 'unlock', 2: 'nonAccess', 3: 'forced', 4: 'unlatch' };

/** The sentence of one history entry: what happened, with the value that matters for its kind. */
export function historyText(t: TFunction, exists: TExists, entry: HistoryEntry): string {
  const short = entry.action.replace(/^matter\./, '');
  const { details } = entry;
  const key = `devices.history.action.${short}`;
  const values: Record<string, unknown> = { ...details };
  if (typeof details.lockOperationType === 'number') {
    const operation = LOCK_OPERATIONS[details.lockOperationType];
    values.operation = operation ? t(`devices.history.lockOperation.${operation}`) : String(details.lockOperationType);
  }
  if (typeof details.doorState === 'number') {
    const doorKey = `devices.state.values.doorLock.doorState.${details.doorState}`;
    values.door = exists(doorKey) ? t(doorKey) : String(details.doorState);
  }
  if (typeof details.lockState === 'number') {
    const lockKey = `devices.state.values.doorLock.lockState.${details.lockState}`;
    values.lock = exists(lockKey) ? t(lockKey) : String(details.lockState);
  }
  if (typeof details.transition === 'string') values.transition = t(`devices.history.transition.${details.transition}`);
  if (typeof details.change === 'string') values.change = t(`devices.history.change.${details.change}`);
  if (typeof details.trigger === 'string') values.trigger = t(`devices.history.trigger.${details.trigger}`);
  return exists(key) ? t(key, values) : entry.action;
}
