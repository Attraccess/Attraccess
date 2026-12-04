import type { DeviceEventPayload } from '@attraccess/matter-contract';
import type { ActuationOrigin } from '../connection/audit';

const DOOR_LOCK = 0x0101;
const BASIC_INFORMATION = 0x0028;
const ACCESS_CONTROL = 0x001f;

/** DoorLock events (Matter 1.3, 5.2.11). */
const LOCK_EVENTS = { alarm: 0, doorStateChange: 1, lockOperation: 2, lockOperationError: 3, lockUserChange: 4 };
/** DoorLock OperationSourceEnum. */
const SOURCE = {
  unspecified: 0,
  manual: 1,
  proprietaryRemote: 2,
  keypad: 3,
  auto: 4,
  button: 5,
  schedule: 6,
  remote: 7,
} as const;
/** AlarmCodeEnum.LockJammed and DoorStateEnum.DoorJammed: the lock cannot move until someone clears it. */
const ALARM_LOCK_JAMMED = 0;
const DOOR_JAMMED = 2;

export type HistoryCategory = 'security' | 'operational' | 'ota';
type Detail = string | number | boolean;

/** What one device event means for the Actuation History, or null when it is telemetry (never audited). */
export type ActuationEntry = {
  action: string;
  category: HistoryCategory;
  origin: ActuationOrigin;
  details: Record<string, Detail>;
  /** A fault the event raises (`set`) or clears (`clear`) on the node's health. */
  fault?: { set: string } | { clear: true };
};

/** What the plugin knows about who could have caused an event. */
export type OriginFacts = {
  /** Attraccess's own fabric index on the device (from its administrators), when known. */
  ownFabricIndex: number | null;
  /** A command of the plugin to this node was in flight or just completed. */
  ownCommandRecent: boolean;
};

const int = (data: Record<string, unknown> | null, key: string): number | undefined => {
  const value = data?.[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
};

/** Only the fields that are present: audit details reject null. */
function compact(fields: Record<string, Detail | undefined>): Record<string, Detail> {
  const result: Record<string, Detail> = {};
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) result[key] = value;
  return result;
}

/**
 * Where a lock event came from. Never an Attraccess user: a user is only ever attributed through the command they
 * requested (`requestedBy` on `command_outcome`). A remote operation on Attraccess's own fabric counts as Attraccess's
 * only when a command of the plugin explains it; otherwise its origin is unknown.
 */
export function originOf(data: Record<string, unknown> | null, facts: OriginFacts): ActuationOrigin {
  const source = int(data, 'operationSource');
  const fabricIndex = int(data, 'fabricIndex');
  switch (source) {
    case SOURCE.manual:
    case SOURCE.button:
      return 'manual';
    case SOURCE.keypad:
      return 'keypad';
    case SOURCE.auto:
      return 'automatic';
    case SOURCE.schedule:
      return 'schedule';
    case SOURCE.remote:
    case SOURCE.proprietaryRemote: {
      const own = facts.ownFabricIndex !== null && fabricIndex === facts.ownFabricIndex;
      if (own) return facts.ownCommandRecent ? 'attraccess_command' : 'unknown';
      return fabricIndex === undefined && source === SOURCE.proprietaryRemote ? 'device' : 'external_fabric';
    }
    case undefined:
    case SOURCE.unspecified:
      return 'unknown';
    default:
      // RFID, biometric, Aliro: a credential presented at the device.
      return 'device';
  }
}

/** Maps one device event to its Actuation History entry. Everything not listed here is telemetry. */
export function actuationOf(event: DeviceEventPayload, facts: OriginFacts): ActuationEntry | null {
  const { data } = event;
  if (event.clusterId === DOOR_LOCK) {
    const lock = {
      lockOperationType: int(data, 'lockOperationType'),
      operationSource: int(data, 'operationSource'),
      userIndex: int(data, 'userIndex'),
      fabricIndex: int(data, 'fabricIndex'),
    };
    switch (event.eventId) {
      case LOCK_EVENTS.lockOperation:
        // A completed operation means the bolt moves again: a jam has cleared.
        return {
          action: 'matter.lock_operated',
          category: 'security',
          origin: originOf(data, facts),
          details: compact(lock),
          fault: { clear: true },
        };
      case LOCK_EVENTS.lockOperationError:
        return {
          action: 'matter.lock_operation_failed',
          category: 'security',
          origin: originOf(data, facts),
          details: compact({ ...lock, operationError: int(data, 'operationError') }),
        };
      case LOCK_EVENTS.alarm: {
        const alarmCode = int(data, 'alarmCode');
        return {
          action: 'matter.lock_alarm',
          category: 'security',
          origin: 'device',
          details: compact({ alarm: alarmCode }),
          ...(alarmCode === ALARM_LOCK_JAMMED ? { fault: { set: 'lock_jammed' } } : {}),
        };
      }
      case LOCK_EVENTS.doorStateChange: {
        const doorState = int(data, 'doorState');
        return {
          action: 'matter.door_state_changed',
          category: 'security',
          origin: 'device',
          details: compact({ doorState }),
          ...(doorState === DOOR_JAMMED ? { fault: { set: 'door_jammed' } } : {}),
        };
      }
      case LOCK_EVENTS.lockUserChange:
        return {
          action: 'matter.lock_user_changed',
          category: 'security',
          origin: originOf(data, facts),
          details: compact({
            lockDataType: int(data, 'lockDataType'),
            dataOperationType: int(data, 'dataOperationType'),
            operationSource: lock.operationSource,
            userIndex: lock.userIndex,
            fabricIndex: lock.fabricIndex,
          }),
        };
      default:
        return null;
    }
  }
  if (event.clusterId === ACCESS_CONTROL && (event.eventId === 0 || event.eventId === 1)) {
    // Access control events are fabric-scoped: only changes to Attraccess's own fabric reach it. One made over a PASE
    // session (`adminPasscodeId` set) is the commissioner granting itself access while adding the device, which is
    // already recorded as `node_commissioned`; it is not another administrator.
    if (data !== null && data.adminPasscodeId !== null && data.adminPasscodeId !== undefined) return null;
    return {
      action: 'matter.administrators_changed',
      category: 'security',
      origin: 'unknown',
      details: { change: 'access_control_changed' },
    };
  }
  if (event.clusterId === BASIC_INFORMATION && event.eventId === 2) {
    // Leave: the device left a fabric.
    return {
      action: 'matter.administrators_changed',
      category: 'security',
      origin: 'device',
      details: { change: 'node_left' },
    };
  }
  return null;
}
