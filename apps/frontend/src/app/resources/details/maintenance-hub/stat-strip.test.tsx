import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ResourceMaintenance } from '@attraccess/react-query-client';
import { StatStrip } from './stat-strip';

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({
    t: (key: string, params?: { value: string }) => (params ? `${key}:${params.value}` : key),
  }),
}));

const now = new Date('2026-09-15T12:00:00Z');
const maintenance = (fields: Partial<ResourceMaintenance>) => fields as ResourceMaintenance;

function tile(label: string) {
  return screen.getByText(label).previousElementSibling?.textContent;
}

it('counts maintenances as active by completion, not by their expected end', () => {
  render(
    <StatStrip
      schedules={[]}
      now={now}
      maintenances={[
        // Past its expected end but not finished: still active.
        maintenance({ id: 1, startTime: '2026-09-15T08:00:00Z', endTime: '2026-09-15T10:00:00Z', completedAt: null }),
        // Finished before its expected end: no longer active.
        maintenance({
          id: 2,
          startTime: '2026-09-15T09:00:00Z',
          endTime: '2026-09-15T11:00:00Z',
          completedAt: '2026-09-15T09:30:00Z',
        }),
        // Not started yet: upcoming, the next run.
        maintenance({ id: 3, startTime: '2026-09-15T15:00:00Z', endTime: null, completedAt: null }),
      ]}
    />,
  );

  expect(tile('stats.active')).toBe('1');
  expect(tile('stats.nextRun')).toBe('stats.nextRunRelative:3h');
  expect(tile('stats.thisMonth')).toBe('3');
});
