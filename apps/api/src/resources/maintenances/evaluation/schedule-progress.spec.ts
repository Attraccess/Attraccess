import {
  ResourceMaintenanceScheduleDurationBasis,
  ResourceMaintenanceScheduleTriggerType,
  UsageDurationUnit,
} from '@attraccess/application-models';
import { scheduleRecord } from '../maintenance-schedule-evaluator.service.maintenance-schedule-evaluator-service.test-fixture';
import { selectedDuration, toScheduleProgress } from './schedule-progress';

const base = { id: 1, resourceId: 1 };
const baseline = new Date('2026-01-01T00:00:00.000Z');
const now = new Date('2026-01-11T00:00:00.000Z');
const HOUR = 3_600_000;

describe('schedule progress', () => {
  it('measures usage hours in the configured unit', () => {
    const schedule = scheduleRecord({
      ...base,
      triggerType: ResourceMaintenanceScheduleTriggerType.USAGE_HOURS,
      usageHoursConfig: { duration: 20, unit: UsageDurationUnit.HOURS } as never,
    });
    expect(toScheduleProgress(schedule, baseline, now, 17 * HOUR, 99)).toEqual({
      current: 17,
      threshold: 20,
      unit: 'hours',
      ratio: 0.85,
    });
  });

  it('counts the duration of the schedule basis', () => {
    const durations = { sessionDurationMs: 5, operatingDurationMs: 3 };
    const operating = scheduleRecord({
      ...base,
      durationBasis: ResourceMaintenanceScheduleDurationBasis.ATTRIBUTABLE_OPERATING_DURATION,
    });
    expect(selectedDuration(operating, durations)).toBe(3);
    expect(selectedDuration(scheduleRecord(base), durations)).toBe(5);
    expect(selectedDuration(operating)).toBe(0);
  });

  it('measures usage counts in sessions', () => {
    const schedule = scheduleRecord({
      ...base,
      triggerType: ResourceMaintenanceScheduleTriggerType.USAGE_COUNT,
      usageCountConfig: { thresholdSessions: 4 } as never,
    });
    expect(toScheduleProgress(schedule, baseline, now, 0, 6)).toEqual({
      current: 6,
      threshold: 4,
      unit: 'sessions',
      ratio: 1.5,
    });
  });

  it('measures a time interval from the baseline and says when it is due', () => {
    const schedule = scheduleRecord({
      ...base,
      timeIntervalConfig: { duration: 40, unit: UsageDurationUnit.DAYS } as never,
    });
    expect(toScheduleProgress(schedule, baseline, now, 0, 0)).toEqual({
      current: 10,
      threshold: 40,
      unit: 'days',
      ratio: 0.25,
      dueAt: new Date('2026-02-10T00:00:00.000Z'),
    });
  });

  it('has no progress without the configuration of the trigger type', () => {
    expect(toScheduleProgress(scheduleRecord(base), baseline, now, 0, 0)).toBeUndefined();
  });
});
