// The door lock events a flow can start from, decoded: every bare enum number of the wire becomes a stable key. Never a
// PIN or another credential: the events carry none, and only the fields listed here are read.
import { DOOR_STATES, LOCK_ALARM_CODES, LOCK_EVENTS, LOCK_OPERATION_ERRORS } from './lock';

type Names = readonly (string | undefined)[];

/** DoorLock LockOperationTypeEnum, by wire value. */
export const LOCK_OPERATION_TYPES = ['lock', 'unlock', 'nonAccessUserEvent', 'forcedUserEvent', 'unlatch'] as const;
/** DoorLock OperationSourceEnum, by wire value. */
export const LOCK_OPERATION_SOURCES = [
  'unspecified',
  'manual',
  'proprietaryRemote',
  'keypad',
  'auto',
  'button',
  'schedule',
  'remote',
  'rfid',
  'biometric',
  'aliro',
] as const;
/** DoorLock LockDataTypeEnum, by wire value: what kind of entry of a lock user changed. */
export const LOCK_DATA_TYPES = [
  'unspecified',
  'programmingCode',
  'userIndex',
  'weekDaySchedule',
  'yearDaySchedule',
  'holidaySchedule',
  'pin',
  'rfid',
  'fingerprint',
  'fingerVein',
  'face',
  'aliroCredentialIssuerKey',
  'aliroEvictableEndpointKey',
  'aliroNonEvictableEndpointKey',
] as const;
/** DoorLock DataOperationTypeEnum, by wire value. */
export const LOCK_DATA_OPERATIONS = ['add', 'clear', 'modify'] as const;

export type LockEventKey = keyof typeof LOCK_EVENTS;

type EventField = { wire: string; names?: Names };
/** One event: the readable fields of its data, and the one its filter narrows. */
export interface LockEventDefinition {
  key: LockEventKey;
  id: number;
  labelKey: string;
  fields: Readonly<Record<string, EventField>>;
  filter: { field: string; options: readonly string[]; titleKey: string; optionKey: (option: string) => string } | null;
}

const p = 'profiles.doorLock';
const enumKey = (option: string) => `profiles.enum.${option}`;
const named = (names: Names): string[] => names.filter((name): name is string => name !== undefined);

const OPERATION_FIELDS = {
  operationType: { wire: 'lockOperationType', names: LOCK_OPERATION_TYPES },
  operationSource: { wire: 'operationSource', names: LOCK_OPERATION_SOURCES },
  userIndex: { wire: 'userIndex' },
  fabricIndex: { wire: 'fabricIndex' },
} as const;

const define = (
  key: LockEventKey,
  fields: LockEventDefinition['fields'],
  filter: { field: string; names: Names; optionKey?: (option: string) => string } | null,
): LockEventDefinition => ({
  key,
  id: LOCK_EVENTS[key],
  labelKey: `${p}.events.${key}`,
  fields,
  filter: filter && {
    field: filter.field,
    options: named(filter.names),
    titleKey: `${p}.eventFilters.${key}`,
    optionKey: filter.optionKey ?? enumKey,
  },
});

export const LOCK_EVENT_DEFINITIONS: readonly LockEventDefinition[] = [
  define(
    'alarm',
    { alarm: { wire: 'alarmCode', names: LOCK_ALARM_CODES } },
    { field: 'alarm', names: LOCK_ALARM_CODES },
  ),
  define(
    'doorStateChange',
    { doorState: { wire: 'doorState', names: DOOR_STATES } },
    { field: 'doorState', names: DOOR_STATES },
  ),
  define('lockOperation', OPERATION_FIELDS, {
    field: 'operationType',
    names: LOCK_OPERATION_TYPES,
    optionKey: (option) => `${p}.operationTypes.${option}`,
  }),
  define(
    'lockOperationError',
    { ...OPERATION_FIELDS, operationError: { wire: 'operationError', names: LOCK_OPERATION_ERRORS } },
    { field: 'operationError', names: LOCK_OPERATION_ERRORS },
  ),
  define(
    'lockUserChange',
    {
      dataType: { wire: 'lockDataType', names: LOCK_DATA_TYPES },
      dataOperation: { wire: 'dataOperationType', names: LOCK_DATA_OPERATIONS },
      operationSource: OPERATION_FIELDS.operationSource,
      userIndex: OPERATION_FIELDS.userIndex,
      fabricIndex: OPERATION_FIELDS.fabricIndex,
    },
    null,
  ),
];

/** The event of a flow's `event` setting or output: `doorLock.<eventKey>`. */
export const lockEventRef = (definition: Pick<LockEventDefinition, 'key'>): string => `doorLock.${definition.key}`;

export const lockEventOf = (ref: unknown): LockEventDefinition | null =>
  LOCK_EVENT_DEFINITIONS.find((definition) => lockEventRef(definition) === ref) ?? null;

export const lockEventById = (eventId: number): LockEventDefinition | null =>
  LOCK_EVENT_DEFINITIONS.find((definition) => definition.id === eventId) ?? null;

/** The readable fields of an event's data. A field the device left out, or a number without a known name, is null. */
export function decodeLockEvent(
  definition: LockEventDefinition,
  data: Readonly<Record<string, unknown>> | null,
): Record<string, string | number | null> {
  return Object.fromEntries(
    Object.entries(definition.fields).map(([name, field]) => {
      const raw = data?.[field.wire];
      if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) return [name, null];
      return [name, field.names ? (field.names[raw] ?? null) : raw];
    }),
  );
}
