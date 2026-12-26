import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CalendarDate } from '@internationalized/date';
import { computeRange, daysBetween, rangeToDateBounds, type Preset } from './compute-range';
beforeEach(() => {
  vi.useFakeTimers();
  // local noon: the presets are local calendar days, so a UTC instant would be another day in far-off time zones
  vi.setSystemTime(new Date(2024, 2, 15, 12));
});
afterEach(() => {
  vi.useRealTimers();
});
it.each<[Preset, string, string]>([
  ['today', '2024-03-15', '2024-03-15'],
  ['yesterday', '2024-03-14', '2024-03-14'],
  ['last7d', '2024-03-09', '2024-03-15'],
  ['last30d', '2024-02-15', '2024-03-15'],
  ['thisMonth', '2024-03-01', '2024-03-15'],
  ['lastMonth', '2024-02-01', '2024-02-29'],
  ['thisYear', '2024-01-01', '2024-03-15'],
])('computes inclusive %s bounds across leap-year dates', (preset, start, end) => {
  const range = computeRange(preset);
  expect(range?.start.toString()).toBe(start);
  expect(range?.end.toString()).toBe(end);
});
it('handles the previous year and custom ranges', () => {
  vi.setSystemTime(new Date(2024, 0, 15, 12));
  expect(computeRange('lastMonth')?.start.toString()).toBe('2023-12-01');
  expect(computeRange('lastMonth')?.end.toString()).toBe('2023-12-31');
  expect(computeRange('custom')).toBeNull();
});
it('counts inclusive days and applies the entire final day to export bounds', () => {
  const range = { start: new CalendarDate(2024, 3, 10), end: new CalendarDate(2024, 3, 15) };
  expect(daysBetween(range)).toBe(6);
  expect(daysBetween(null)).toBeNull();
  expect(rangeToDateBounds(range, new Date(0))).toEqual({
    start: new Date(2024, 2, 10),
    end: new Date(2024, 2, 15, 23, 59, 59, 999),
  });
});
it('does not mutate the fallback date when there is no selected range', () => {
  const fallback = new Date(2024, 2, 15, 12, 34);
  expect(rangeToDateBounds(null, fallback)).toEqual({ start: fallback, end: new Date(2024, 2, 15, 23, 59, 59, 999) });
  expect(fallback).toEqual(new Date(2024, 2, 15, 12, 34));
});
