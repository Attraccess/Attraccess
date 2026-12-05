import { describe, expect, it } from 'vitest';
import {
  isMaintenanceActive,
  isMaintenanceOverdue,
  isMaintenancePast,
  isMaintenanceUpcoming,
} from './maintenanceState';

describe('maintenance state', () => {
  const now = new Date('2030-06-01T12:00:00Z');
  const state = (maintenance: Parameters<typeof isMaintenanceActive>[0]) => ({
    upcoming: isMaintenanceUpcoming(maintenance, now),
    active: isMaintenanceActive(maintenance, now),
    past: isMaintenancePast(maintenance),
    overdue: isMaintenanceOverdue(maintenance, now),
  });

  it('is active from its start until finished, whatever the expected end says', () => {
    expect(state({ startTime: '2030-05-31T12:00:00Z', endTime: '2030-06-03T12:00:00Z' })).toEqual({
      upcoming: false,
      active: true,
      past: false,
      overdue: false,
    });
    expect(state({ startTime: '2030-05-31T12:00:00Z', endTime: '2030-06-01T00:00:00Z', completedAt: null })).toEqual({
      upcoming: false,
      active: true,
      past: false,
      overdue: true,
    });
    expect(state({ startTime: now.toISOString(), endTime: null })).toMatchObject({ active: true, upcoming: false });
  });

  it('is upcoming before its start and past once finished', () => {
    expect(state({ startTime: '2030-06-01T12:00:01Z' })).toMatchObject({ upcoming: true, active: false, past: false });
    expect(
      state({
        startTime: '2030-05-01T00:00:00Z',
        endTime: '2030-05-02T00:00:00Z',
        completedAt: '2030-05-02T00:00:00Z',
      }),
    ).toEqual({ upcoming: false, active: false, past: true, overdue: false });
  });
});
