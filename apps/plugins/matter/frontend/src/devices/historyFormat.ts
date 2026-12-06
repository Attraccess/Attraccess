import type { TExists, TFunction } from '@attraccess/plugins-frontend-ui';
import { UNCERTAIN_RESULTS, type CommandResultCode } from '../../../shared/profiles';
import type { HistoryEntryView } from './api';

/** DoorLock LockOperationTypeEnum. */
const LOCK_OPERATIONS: Record<number, string> = { 0: 'lock', 1: 'unlock', 2: 'nonAccess', 3: 'forced', 4: 'unlatch' };

/** A code's label from `devices.history.<group>`, or the raw code for one this version does not know. */
function labelled(t: TFunction, exists: TExists, group: string, code: number | string): string {
  const key = `devices.history.${group}.${code}`;
  return exists(key) ? t(key) : String(code);
}

/**
 * Whether an entry gets the "Failed" chip. The audit log knows only succeeded and failed, so it files an uncertain
 * command and its late report under failed; neither is a known failure, and the chip must not say so.
 */
export function showsFailed({ outcome, details }: HistoryEntryView): boolean {
  if (outcome !== 'failed') return false;
  return !details.lateReport && !UNCERTAIN_RESULTS.includes(details.outcome as CommandResultCode);
}

const nameOf = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/**
 * A rename: the device got a name, lost it (an empty name clears it) or got another one. The previous name is only
 * there when the device had one. A part other than the device itself is named with its number.
 */
function labelChangeText(t: TFunction, { details, endpointId }: HistoryEntryView): string {
  const to = nameOf(details.nodeLabel);
  const from = nameOf(details.previousNodeLabel);
  let text = t('devices.history.nodeLabel.cleared');
  if (to && from) text = t('devices.history.action.node_label_changed', { from, to });
  else if (to) text = t('devices.history.nodeLabel.named', { name: to });
  return endpointId ? t('devices.history.nodeLabel.part', { text, endpointId }) : text;
}

/** The sentence of one history entry: what happened, with the value that matters for its kind. */
export function historyText(t: TFunction, exists: TExists, entry: HistoryEntryView): string {
  const short = entry.action.replace(/^matter\./, '');
  if (short === 'node_label_changed') return labelChangeText(t, entry);
  const { details } = entry;
  const key = `devices.history.action.${short}`;
  const values: Record<string, unknown> = { ...details };
  // A device that names no operation (or one this version does not know) still reads as a lock operation.
  values.operation = t('devices.history.lockOperation.unknown');
  if (typeof details.lockOperationType === 'number') {
    const operation = LOCK_OPERATIONS[details.lockOperationType];
    if (operation) values.operation = t(`devices.history.lockOperation.${operation}`);
  }
  if (typeof details.doorState === 'number') {
    const doorKey = `devices.state.values.doorLock.doorState.${details.doorState}`;
    values.door = exists(doorKey) ? t(doorKey) : String(details.doorState);
  }
  if (typeof details.lockState === 'number') {
    const lockKey = `devices.state.values.doorLock.lockState.${details.lockState}`;
    values.lock = exists(lockKey) ? t(lockKey) : String(details.lockState);
  }
  if (typeof details.alarm === 'number') values.alarm = labelled(t, exists, 'alarm', details.alarm);
  // A failed operation always says why; a device that gave no reason reports "unspecified".
  values.error = labelled(
    t,
    exists,
    'operationError',
    typeof details.operationError === 'number' ? details.operationError : 0,
  );
  if (typeof details.outcome === 'string') {
    // A late report repeats the command's result in its entry: it says what arrived afterwards instead.
    const late = details.matchesRequested ? 'lateMatches' : 'lateDiffers';
    values.outcome = labelled(t, exists, 'commandOutcome', details.lateReport ? late : details.outcome);
  }
  if (typeof details.transition === 'string') values.transition = t(`devices.history.transition.${details.transition}`);
  if (typeof details.change === 'string') values.change = t(`devices.history.change.${details.change}`);
  if (typeof details.mode === 'string') values.mode = t(`devices.history.removalMode.${details.mode}`);
  if (typeof details.reason === 'string' && short === 'node_removal_failed') {
    values.reason = labelled(t, exists, 'removalReason', details.reason);
  }
  return exists(key) ? t(key, values) : entry.action;
}
