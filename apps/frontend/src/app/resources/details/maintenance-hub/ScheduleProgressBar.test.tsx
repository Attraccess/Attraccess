import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MaintenanceScheduleProgressUnit } from '@attraccess/react-query-client';
import { ScheduleProgressBar } from './ScheduleProgressBar';

afterEach(cleanup);

it('names the schedule and how far it is, never rounded up to the threshold', () => {
  render(
    <ScheduleProgressBar
      name="Lens cleaning"
      progress={{ current: 19.98, threshold: 20, unit: MaintenanceScheduleProgressUnit.HOURS, ratio: 0.999 }}
    />,
  );

  const meter = screen.getByRole('meter');
  expect(meter.textContent).toContain('Lens cleaning · 19.9 of 20 h');
  expect(meter.getAttribute('aria-valuetext')).toBe('19.9 of 20 h');
});

it('fills at most the whole bar when the threshold is exceeded', () => {
  render(
    <ScheduleProgressBar
      name="Belt"
      progress={{ current: 6, threshold: 4, unit: MaintenanceScheduleProgressUnit.SESSIONS, ratio: 1.5 }}
    />,
  );

  expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('100');
});

it('keeps the name for screen readers only where it already stands above the bar', () => {
  render(
    <ScheduleProgressBar
      name="Lens cleaning"
      showName={false}
      progress={{ current: 5, threshold: 20, unit: MaintenanceScheduleProgressUnit.HOURS, ratio: 0.25 }}
    />,
  );

  expect(screen.getByText('Lens cleaning ·')).toHaveClass('sr-only');
});

it.each([
  [0.84, 'accent'],
  [0.85, 'warning'],
  [1, 'danger'],
])('colours a schedule at %s of its interval %s', (ratio, color) => {
  render(
    <ScheduleProgressBar
      name="Belt"
      progress={{ current: ratio * 100, threshold: 100, unit: MaintenanceScheduleProgressUnit.SESSIONS, ratio }}
    />,
  );

  expect(screen.getByRole('meter')).toHaveClass(`meter--${color}`);
});
