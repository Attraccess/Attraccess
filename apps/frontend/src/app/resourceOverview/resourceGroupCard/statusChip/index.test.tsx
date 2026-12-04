import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ApiError } from '@attraccess/react-query-client';
import { StatusChip } from './index';

let sessionData: unknown;
let maintenanceData: unknown;
let sessionError: unknown;
let sessionPending: boolean;
let maintenancePending: boolean;
let now: Date;
let maintenanceQuery: unknown;
const running = { id: 1, startTime: '2030-01-01T00:00:00Z', endTime: null, completedAt: null };

vi.mock('../../../../hooks/useMaintenanceNow', () => ({ useMaintenanceNow: () => now }));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({
    t: (key: string, params?: { count: number; max: number }) => {
      const dict: Record<string, string> = {
        'status.inUseCount': `In use ${params?.count}/${params?.max}`,
        'status.full': 'Full',
        'status.inUse': 'In Use',
        'status.available': 'Available',
        'status.maintenance': 'In Maintenance',
      };
      return dict[key] ?? key;
    },
  }),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ApiError: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ApiError,
  useResourceUsageGetActiveSession: () => ({
    data: sessionData,
    error: sessionError,
    isPending: sessionPending,
  }),
  useFindMaintenances: (options: { query: unknown }) => {
    maintenanceQuery = options.query;
    return { data: maintenanceData, isPending: maintenancePending };
  },
}));

const forbidden = () =>
  new ApiError(
    { method: 'GET', url: '/api/resources/1/usage/active' },
    { url: '/api/resources/1/usage/active', ok: false, status: 403, statusText: 'Forbidden', body: undefined },
    'Forbidden',
  );

describe('StatusChip', () => {
  beforeEach(() => {
    sessionData = undefined;
    maintenanceData = undefined;
    sessionError = undefined;
    sessionPending = false;
    maintenancePending = false;
    now = new Date('2030-06-01T12:00:00Z');
  });

  it('reads upcoming maintenances too, so it can flip at their start without a refetch', () => {
    render(<StatusChip resourceId={1} />);
    expect(maintenanceQuery).toEqual({ includeActive: true, includeUpcoming: true, includePast: false });
  });

  it('shows nothing while the session read is pending, not a provisional Available', () => {
    sessionPending = true;
    const { container } = render(<StatusChip resourceId={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing while the maintenance read is pending, not an Available that turns into In Maintenance', () => {
    maintenancePending = true;
    const { container } = render(<StatusChip resourceId={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows no activity status when activity is not visible to the viewer (403)', () => {
    sessionError = forbidden();
    const { container } = render(<StatusChip resourceId={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('still shows maintenance when activity is not visible to the viewer (403)', () => {
    sessionError = forbidden();
    maintenanceData = { data: [running] };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Maintenance')).toBeInTheDocument();
    expect(screen.queryByText('Available')).not.toBeInTheDocument();
  });

  it('shows Available when idle and not under maintenance', () => {
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Available')).toBeInTheDocument();
  });

  it('shows In Use when there is an active session', () => {
    sessionData = { usage: { id: 1 } };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Use')).toBeInTheDocument();
  });

  it('shows In Maintenance when active maintenance exists and no session', () => {
    maintenanceData = { data: [running] };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Maintenance')).toBeInTheDocument();
    expect(screen.queryByText('Available')).not.toBeInTheDocument();
  });

  it('prioritizes an active session over maintenance', () => {
    sessionData = { usage: { id: 1 } };
    maintenanceData = { data: [running] };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Use')).toBeInTheDocument();
    expect(screen.queryByText('In Maintenance')).not.toBeInTheDocument();
  });

  it('shows In use k/N while a parallel machine still has free slots', () => {
    sessionData = { usage: { id: 1 }, activeSessionCount: 2, maxParallelSessions: 3 };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In use 2/3')).toBeInTheDocument();
  });

  it('shows Full when all parallel slots are taken', () => {
    sessionData = { usage: { id: 1 }, activeSessionCount: 3, maxParallelSessions: 3 };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Full')).toBeInTheDocument();
  });

  it('shows Full when more sessions run than the limit allows', () => {
    sessionData = { usage: { id: 1 }, activeSessionCount: 4, maxParallelSessions: 3 };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Full')).toBeInTheDocument();
  });

  it('keeps the plain In Use label at limit 1', () => {
    sessionData = { usage: { id: 1 }, activeSessionCount: 1, maxParallelSessions: 1 };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Use')).toBeInTheDocument();
  });

  it('shows Available for a parallel machine without sessions', () => {
    sessionData = { usage: null, activeSessionCount: 0, maxParallelSessions: 3 };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Available')).toBeInTheDocument();
  });

  it('ignores an upcoming maintenance and turns to In Maintenance once its start passes', () => {
    maintenanceData = { data: [{ id: 2, startTime: '2030-06-01T12:00:30Z', endTime: null, completedAt: null }] };
    now = new Date('2030-06-01T12:00:00Z');
    const { rerender } = render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Available')).toBeInTheDocument();

    now = new Date('2030-06-01T12:00:30Z');
    rerender(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Maintenance')).toBeInTheDocument();
  });

  it('stays In Maintenance after the expected end has passed while the maintenance is unfinished', () => {
    maintenanceData = {
      data: [{ id: 3, startTime: '2030-05-01T00:00:00Z', endTime: '2030-05-02T00:00:00Z', completedAt: null }],
    };
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Maintenance')).toBeInTheDocument();
  });
});
