import { describe, expect, it } from 'vitest';
import { formatHoursMinutes } from './formatHoursMinutes';

describe('formatHoursMinutes', () => {
  it('drops the seconds and pads the minutes', () => {
    expect(formatHoursMinutes(0)).toBe('0:00');
    expect(formatHoursMinutes(3_720_000)).toBe('1:02');
    expect(formatHoursMinutes(61_200_000)).toBe('17:00');
    expect(formatHoursMinutes(-5)).toBe('0:00');
  });
});
