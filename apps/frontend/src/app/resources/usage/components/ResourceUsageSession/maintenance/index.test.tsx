import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MaintenanceInProgressDisplay } from './index';

const { maintenances, clock } = vi.hoisted(() => ({
  maintenances: { value: [] as Array<Record<string, unknown>> },
  clock: { now: new Date('2030-06-01T12:00:00Z') },
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
  DateTimeDisplay: ({ date }: { date: string }) => <time>{date}</time>,
}));
vi.mock('../../../../../../hooks/useNow', () => ({ useNow: () => clock.now }));
vi.mock('../../../../../../components/ResourceIntroducersList', () => ({ ResourceIntroducersList: () => null }));
vi.mock('../../StartSessionControls', () => ({ StartSessionControls: () => null }));
vi.mock('../../../../details/maintenance-management/mark-done', () => ({ MarkDoneModal: () => null }));
vi.mock('../../../../../../components/MaintenanceReasonDisplay', () => ({
  MaintenanceReasonDisplay: ({ reason }: { reason: string }) => <>{reason}</>,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useFindMaintenances: () => ({ data: { data: maintenances.value } }),
  useCanManageMaintenance: () => ({ data: { canManage: false } }),
}));

const started = { id: 1, startTime: '2030-06-01T10:00:00Z', completedAt: null, reason: 'Belt change' };

describe('MaintenanceInProgressDisplay', () => {
  beforeEach(() => {
    clock.now = new Date('2030-06-01T12:00:00Z');
  });

  it('labels the end of an unfinished maintenance as the expected end, not as its end', () => {
    maintenances.value = [{ ...started, endTime: '2030-06-01T14:00:00Z' }];
    render(<MaintenanceInProgressDisplay resourceId={7} now={clock.now} />);

    expect(screen.getByText('alert.since', { exact: false })).toHaveTextContent('2030-06-01T10:00:00Z');
    expect(screen.getByText('alert.expectedEnd', { exact: false })).toHaveTextContent('2030-06-01T14:00:00Z');
    expect(screen.queryByText('alert.overdue')).not.toBeInTheDocument();
  });

  it('marks a passed expected end as overdue while the maintenance is still running', () => {
    maintenances.value = [{ ...started, endTime: '2030-06-01T11:00:00Z' }];
    render(<MaintenanceInProgressDisplay resourceId={7} now={clock.now} />);

    expect(screen.getByText('alert.overdue')).toBeInTheDocument();
  });

  it('shows no end at all when no expected end is known', () => {
    maintenances.value = [{ ...started, endTime: null }];
    render(<MaintenanceInProgressDisplay resourceId={7} now={clock.now} />);

    expect(screen.getByText('alert.since', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('alert.expectedEnd', { exact: false })).not.toBeInTheDocument();
  });

  it('lists only the maintenances that have started, by the time its parent decided with', () => {
    maintenances.value = [
      { ...started, endTime: null },
      { ...started, id: 2, startTime: '2030-06-01T13:00:00Z', reason: 'Not yet' },
    ];
    render(<MaintenanceInProgressDisplay resourceId={7} now={clock.now} />);

    expect(screen.getByText('Belt change')).toBeInTheDocument();
    expect(screen.queryByText('Not yet')).not.toBeInTheDocument();
  });
});
