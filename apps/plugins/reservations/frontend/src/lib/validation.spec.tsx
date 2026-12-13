import { describe, expect, it } from 'vitest';
import { validateSettingsForm } from './validation';

describe('validateSettingsForm', () => {
  const values = {
    enabled: true,
    approvalRequired: false,
    timeStepMinutes: 15,
    minDurationMinutes: 15,
    maxDurationMinutes: 240,
    maxAdvanceDays: 30,
    minLeadMinutes: 0,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    maxActiveBookingsPerUser: 3,
    whoCanBook: 'can-start' as const,
    confirmWindowMinutes: 60,
    checkInEnabled: true,
    checkInGraceMinutes: 15,
    earlyCheckInMinutes: 15,
    handoverReminderMinutes: 15,
    bookableHours: {},
  };

  it('accepts the defaults and mirrors the API ranges', () => {
    expect(validateSettingsForm(values)).toEqual({});
    expect(validateSettingsForm({ ...values, confirmWindowMinutes: 1441 }).confirmWindowMinutes).toBe('range');
    expect(validateSettingsForm({ ...values, checkInGraceMinutes: 0 }).checkInGraceMinutes).toBe('range');
    expect(validateSettingsForm({ ...values, timeStepMinutes: 7 }).timeStepMinutes).toBe('stepDividesDay');
    expect(validateSettingsForm({ ...values, minDurationMinutes: 30, maxDurationMinutes: 15 }).maxDurationMinutes).toBe(
      'maxBelowMin',
    );
    expect(validateSettingsForm({ ...values, minDurationMinutes: 20 }).minDurationMinutes).toBe('multipleOfStep');
  });

  it('validates bookable hour ranges', () => {
    const bad = (range: { start: string; end: string }[]) =>
      validateSettingsForm({ ...values, bookableHours: { mon: range } })['bookableHours.mon'];
    expect(bad([{ start: '09:00', end: '24:00' }])).toBeUndefined();
    expect(bad([{ start: '9', end: '17:00' }])).toBe('timeFormat');
    expect(bad([{ start: '10:00', end: '09:00' }])).toBe('endAfterStart');
    expect(
      bad([
        { start: '08:00', end: '12:00' },
        { start: '11:00', end: '13:00' },
      ]),
    ).toBe('overlap');
  });
});
