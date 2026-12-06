// Readable names for the raw Matter enum numbers history entries keep, written next to them so an entry reads on its
// own. English, like every stored label. Matter 1.3 Door Lock cluster enumerations.
import { compact, type Detail } from './subject';

type Names = readonly (string | undefined)[];

const LOCK_STATE: Names = ['not fully locked', 'locked', 'unlocked', 'unlatched'];
const ALARM: Names = [
  'lock jammed',
  'lock factory reset',
  undefined,
  'radio power cycled',
  'wrong code entry limit',
  'front escutcheon removed',
  'door forced open',
  'door ajar',
  'forced user',
];
const DOOR_STATE: Names = ['open', 'closed', 'jammed', 'forced open', 'unspecified error', 'ajar'];
const OPERATION_TYPE: Names = ['lock', 'unlock', 'non-access user event', 'forced user event', 'unlatch'];
const OPERATION_SOURCE: Names = [
  'unspecified',
  'manual',
  'proprietary remote',
  'keypad',
  'auto relock',
  'button',
  'schedule',
  'remote',
  'RFID',
  'biometric',
  'Aliro',
];
const OPERATION_ERROR: Names = [
  'unspecified',
  'invalid credential',
  'disabled user denied',
  'restricted',
  'insufficient battery',
];
const LOCK_DATA_TYPE: Names = [
  'unspecified',
  'programming code',
  'user index',
  'week day schedule',
  'year day schedule',
  'holiday schedule',
  'PIN',
  'RFID',
  'fingerprint',
  'finger vein',
  'face',
  'Aliro credential issuer key',
  'Aliro evictable endpoint key',
  'Aliro non-evictable endpoint key',
];
const DATA_OPERATION: Names = ['add', 'clear', 'modify'];

const NAMED: Readonly<Record<string, Names>> = {
  lockState: LOCK_STATE,
  previousLockState: LOCK_STATE,
  alarm: ALARM,
  doorState: DOOR_STATE,
  lockOperationType: OPERATION_TYPE,
  operationSource: OPERATION_SOURCE,
  operationError: OPERATION_ERROR,
  lockDataType: LOCK_DATA_TYPE,
  dataOperationType: DATA_OPERATION,
};

export const ORIGIN_LABELS: Readonly<Record<string, string>> = {
  attraccess_command: 'Attraccess command',
  external_fabric: 'another controller',
  manual: 'by hand',
  keypad: 'keypad',
  automatic: 'automatic',
  schedule: 'schedule',
  device: 'the device',
  unknown: 'unknown',
};

/** The labels of the numbers among `details`: `<field>Label` for each one with a known name. */
export function enumLabels(details: Record<string, Detail>): Record<string, Detail> {
  return compact(
    Object.fromEntries(
      Object.entries(details)
        .filter(([field]) => Object.hasOwn(NAMED, field))
        .map(([field, value]) => [`${field}Label`, NAMED[field][value as number]]),
    ),
  );
}
