import type { DeviceEventPayload } from '@attraccess/matter-contract';
import { faultOf } from './faults';

const event = (clusterId: number, eventId: number, data: Record<string, unknown> | null = null) =>
  ({ clusterId, eventId, data }) as DeviceEventPayload;

describe('device faults from events', () => {
  it('raises a fault for a jammed lock or door', () => {
    expect(faultOf(event(0x101, 0, { alarmCode: 0 }))).toBe('lock_jammed');
    expect(faultOf(event(0x101, 1, { doorState: 2 }))).toBe('door_jammed');
  });

  it('clears the fault when the lock operates again', () => {
    expect(faultOf(event(0x101, 2, {}))).toBeNull();
  });

  it('says nothing for other alarms, door states, events and clusters', () => {
    expect(faultOf(event(0x101, 0, { alarmCode: 4 }))).toBeUndefined();
    expect(faultOf(event(0x101, 1, { doorState: 1 }))).toBeUndefined();
    expect(faultOf(event(0x101, 3))).toBeUndefined();
    expect(faultOf(event(0x006, 2))).toBeUndefined();
  });
});
