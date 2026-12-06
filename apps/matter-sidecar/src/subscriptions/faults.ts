import type { DeviceEventPayload } from '@attraccess/matter-contract';
import type { DeviceFault } from './health';

const DOOR_LOCK = 0x0101;
/** DoorLock events (Matter 1.3, 5.2.11). */
const ALARM = 0;
const DOOR_STATE_CHANGE = 1;
const LOCK_OPERATION = 2;
/** AlarmCodeEnum.LockJammed and DoorStateEnum.DoorJammed: the lock cannot move until someone clears it. */
const ALARM_LOCK_JAMMED = 0;
const DOOR_JAMMED = 2;

/**
 * What an event does to a device's fault: a fault it raises, null when it clears one (a completed operation means the
 * bolt moves again), undefined when it says nothing.
 */
export function faultOf(event: DeviceEventPayload): DeviceFault | null | undefined {
  if (event.clusterId !== DOOR_LOCK) return undefined;
  if (event.eventId === LOCK_OPERATION) return null;
  if (event.eventId === ALARM && event.data?.alarmCode === ALARM_LOCK_JAMMED) return 'lock_jammed';
  if (event.eventId === DOOR_STATE_CHANGE && event.data?.doorState === DOOR_JAMMED) return 'door_jammed';
  return undefined;
}
