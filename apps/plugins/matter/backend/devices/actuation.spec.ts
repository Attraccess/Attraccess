import type { DeviceEventPayload } from '@attraccess/matter-contract';
import { actuationOf, originOf } from './actuation';

const event = (clusterId: number, eventId: number, data: Record<string, unknown> | null): DeviceEventPayload => ({
  fabricId: '1',
  nodeId: '5',
  endpointId: 1,
  clusterId,
  eventId,
  eventNumber: '10',
  priority: 'critical',
  deviceTimestamp: null,
  systemTimestampMs: null,
  receivedAt: '2026-12-01T12:00:00.000Z',
  data,
  source: 'subscription',
});
const facts = { ownFabricIndex: 2, ownCommandRecent: false };

describe('Actuation History mapping', () => {
  it('derives the origin from the operation source and fabric, never an Attraccess user', () => {
    expect(originOf({ operationSource: 1 }, facts)).toBe('manual');
    expect(originOf({ operationSource: 3 }, facts)).toBe('keypad');
    expect(originOf({ operationSource: 4 }, facts)).toBe('automatic');
    expect(originOf({ operationSource: 6 }, facts)).toBe('schedule');
    expect(originOf({ operationSource: 7, fabricIndex: 1 }, facts)).toBe('external_fabric');
    // Attraccess's own fabric counts as its command only when a command of the plugin explains it.
    expect(originOf({ operationSource: 7, fabricIndex: 2 }, facts)).toBe('unknown');
    expect(originOf({ operationSource: 7, fabricIndex: 2 }, { ...facts, ownCommandRecent: true })).toBe(
      'attraccess_command',
    );
    expect(originOf({ operationSource: 8 }, facts)).toBe('device');
    expect(originOf({}, facts)).toBe('unknown');
    expect(originOf(null, facts)).toBe('unknown');
  });

  it('records lock operations, errors, alarms, door states and user changes as security entries', () => {
    expect(actuationOf(event(0x0101, 2, { lockOperationType: 1, operationSource: 3, userIndex: 4 }), facts)).toEqual({
      action: 'matter.lock_operated',
      category: 'security',
      origin: 'keypad',
      details: {
        lockOperationType: 1,
        lockOperationTypeLabel: 'unlock',
        operationSource: 3,
        operationSourceLabel: 'keypad',
        userIndex: 4,
      },
    });
    expect(
      actuationOf(event(0x0101, 3, { lockOperationType: 1, operationSource: 1, operationError: 2 }), facts),
    ).toMatchObject({ action: 'matter.lock_operation_failed', origin: 'manual', details: { operationError: 2 } });
    expect(actuationOf(event(0x0101, 0, { alarmCode: 0 }), facts)).toMatchObject({
      action: 'matter.lock_alarm',
      details: { alarm: 0 },
    });
    expect(actuationOf(event(0x0101, 1, { doorState: 0 }), facts)).toMatchObject({
      action: 'matter.door_state_changed',
      details: { doorState: 0 },
    });
    expect(actuationOf(event(0x0101, 4, { lockDataType: 2, dataOperationType: 0 }), facts)).toMatchObject({
      action: 'matter.lock_user_changed',
    });
  });

  it('records administrator changes and a node leaving, and leaves telemetry and start-ups out', () => {
    expect(actuationOf(event(0x001f, 0, {}), facts)).toMatchObject({
      action: 'matter.administrators_changed',
      details: { change: 'access_control_changed' },
    });
    // Attraccess's own commissioner writing the ACL over PASE is the commissioning, not another administrator.
    expect(
      actuationOf(event(0x001f, 0, { adminNodeId: null, adminPasscodeId: 0, changeType: 1, fabricIndex: 1 }), facts),
    ).toBeNull();
    expect(
      actuationOf(event(0x001f, 0, { adminNodeId: '42', adminPasscodeId: null, changeType: 0, fabricIndex: 1 }), facts),
    ).toMatchObject({ action: 'matter.administrators_changed' });
    expect(actuationOf(event(0x0028, 2, {}), facts)).toMatchObject({ details: { change: 'node_left' } });
    expect(actuationOf(event(0x0028, 0, {}), facts)).toBeNull();
    expect(actuationOf(event(0x0006, 0, {}), facts)).toBeNull();
    expect(actuationOf(event(0x0101, 9, {}), facts)).toBeNull();
  });
});
