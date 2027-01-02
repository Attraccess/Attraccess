// Component tests for the operating-timeline diagnostics tab (ATT-1024)
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { withoutPlaceholderData } from '../../../../test-utils/withoutPlaceholderData';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceDiagnosticsTab } from './ResourceDiagnosticsTab';

const getState = vi.fn();
const getTransitions = vi.fn();
const getDataQuality = vi.fn();
const verifyTimeline = vi.fn();
const useOperatingDurationMock = vi.fn();

vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useParams: () => ({ id: '11' }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useResourceOperatingDiagnosticsGetState: (...args: unknown[]) => getState(...args),
  useResourceOperatingDiagnosticsGetTransitions: (...args: unknown[]) =>
    getTransitions(...withoutPlaceholderData(args)),
  useResourceOperatingDiagnosticsGetDataQuality: (...args: unknown[]) => getDataQuality(...args),
  useResourceOperatingDiagnosticsVerifyTimeline: (...args: unknown[]) => verifyTimeline(...args),
}));
vi.mock('../../operatingDuration', () => ({
  useOperatingDuration: (...args: unknown[]) => useOperatingDurationMock(...args),
}));

const MINUTE = 60_000;

const renderTab = (url = '/') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <ResourceDiagnosticsTab />
    </MemoryRouter>,
  );
const sorted = (direction: 'asc' | 'desc') => ({ sortBy: 'timestamp', sortDirection: direction });

describe('ResourceDiagnosticsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getState.mockReturnValue({
      data: {
        state: 'operating',
        openInterval: { id: 5, startTime: '2026-09-18T08:00:00.000Z' },
        lastTransitionAt: '2026-09-18T08:00:00.000Z',
      },
      isLoading: false,
    });
    getTransitions.mockReturnValue({
      data: {
        items: [
          { timestamp: '2026-09-18T08:00:00.000Z', state: 'operating', intervalId: 5, source: 'flow-signal' },
          { timestamp: '2026-09-17T16:00:00.000Z', state: 'idle', intervalId: 4, source: 'flow-signal' },
        ],
        totalIntervals: 25,
        page: 1,
        limit: 10,
      },
      isLoading: false,
    });
    useOperatingDurationMock.mockReturnValue({
      data: {
        sessionDurationMs: 100 * MINUTE,
        personDurationMs: 100 * MINUTE,
        operatingDataAvailable: true,
        operatingDurationMs: 120 * MINUTE,
        unattributedOperatingDurationMs: 30 * MINUTE,
        isOperating: true,
        isProvisional: true,
        attributions: [],
      },
      isLoading: false,
    });
    getDataQuality.mockReturnValue({
      data: {
        trackingConfigured: true,
        issues: [{ kind: 'stale-signal', count: 1, message: 'No signal recently', intervalIds: [] }],
      },
      isLoading: false,
    });
    verifyTimeline.mockReturnValue({ data: undefined, isFetching: false, refetch: vi.fn() });
  });

  it('renders the current operating state', () => {
    renderTab();

    expect(screen.getByTestId('diagnostics-state-chip')).toHaveTextContent('Operating');
    expect(getState).toHaveBeenCalledWith({ path: { resourceId: 11 } });
  });

  it('renders data-quality issues as warnings', () => {
    renderTab();

    expect(screen.getByTestId('diagnostics-issue-stale-signal')).toBeInTheDocument();
    expect(screen.getByText('No signal recently')).toBeInTheDocument();
  });

  it('renders the shared unattributed summary with the shared duration formatter', () => {
    renderTab();

    // The summary comes from the shared operating-attribution endpoint (single derivation path).
    expect(useOperatingDurationMock).toHaveBeenCalledWith(
      11,
      true,
      expect.objectContaining({ start: expect.any(Date), end: expect.any(Date) }),
    );
    expect(screen.getByTestId('diagnostics-operating-duration')).toHaveTextContent('2:00:00');
    expect(screen.getByTestId('diagnostics-attributed-duration')).toHaveTextContent('1:30:00');
    expect(screen.getByTestId('diagnostics-unattributed-duration')).toHaveTextContent('0:30:00');
    expect(screen.getByText('Provisional (open intervals included)')).toBeInTheDocument();
  });

  it('shows unavailable instead of zero when the resource never produced operating data', () => {
    useOperatingDurationMock.mockReturnValue({
      data: {
        sessionDurationMs: 60 * MINUTE,
        personDurationMs: 60 * MINUTE,
        operatingDataAvailable: false,
        operatingDurationMs: null,
        unattributedOperatingDurationMs: null,
        isOperating: false,
        isProvisional: false,
        attributions: [],
      },
      isLoading: false,
    });
    renderTab();

    expect(screen.getByTestId('diagnostics-unattributed-unavailable')).toHaveTextContent(
      'No operating data has ever been recorded for this resource — durations are unavailable, not zero.',
    );
    expect(screen.queryByTestId('diagnostics-operating-duration')).not.toBeInTheDocument();
  });

  it('offers authorized administrators a direct setup action when tracking is missing', () => {
    getDataQuality.mockReturnValue({ data: { trackingConfigured: false, issues: [] }, isLoading: false });
    renderTab();
    expect(screen.getByRole('link', { name: 'Set up operating/idle signals' })).toHaveAttribute(
      'href',
      '/resources/11/flows',
    );
    expect(screen.getByText(/Configure operating and idle signals in Flows/)).toBeInTheDocument();
  });

  it('renders the derived transition history', () => {
    renderTab();

    const table = screen.getByTestId('diagnostics-transitions');
    expect(table).toHaveTextContent('Flow signal');
    expect(table).toHaveTextContent('#5');
    expect(table).toHaveTextContent('#4');
    expect(screen.getByText('Page 1/3 · 25 intervals')).toBeInTheDocument();
  });

  it('runs timeline verification on demand and shows the result', async () => {
    const refetch = vi.fn();
    verifyTimeline.mockReturnValue({
      data: {
        consistent: true,
        recomputedOperatingDurationMs: 120 * MINUTE,
        operatingDataAvailable: true,
        reportedOperatingDurationMs: 120 * MINUTE,
        intervalCount: 4,
        checks: [
          { name: 'operating-duration-matches', passed: true, detail: null },
          { name: 'attribution-partition-matches', passed: true, detail: null },
          { name: 'attributions-within-operating-duration', passed: true, detail: null },
        ],
      },
      isFetching: false,
      refetch,
    });
    renderTab();

    await userEvent.click(screen.getByTestId('diagnostics-run-verification'));

    await waitFor(() => expect(refetch).toHaveBeenCalled());
    expect(screen.getByText('Timeline consistent')).toBeInTheDocument();
    expect(screen.getByTestId('diagnostics-verification')).toHaveTextContent('2:00:00');
    expect(screen.getByTestId('diagnostics-check-operating-duration-matches')).toHaveTextContent(
      'Operating duration matches the timeline',
    );
  });

  it('renders a null reported duration as unavailable, not as zero', () => {
    verifyTimeline.mockReturnValue({
      data: {
        consistent: true,
        recomputedOperatingDurationMs: 0,
        operatingDataAvailable: false,
        reportedOperatingDurationMs: null,
        intervalCount: 0,
        checks: [{ name: 'operating-duration-matches', passed: true, detail: null }],
      },
      isFetching: false,
      refetch: vi.fn(),
    });
    renderTab();

    expect(screen.getByTestId('diagnostics-verification')).toHaveTextContent('unavailable');
  });

  it('does not run verification before the operator asks for it', () => {
    renderTab();

    expect(verifyTimeline).toHaveBeenCalledWith(
      expect.objectContaining({ path: { resourceId: 11 } }),
      undefined,
      expect.objectContaining({ enabled: false }),
    );
  });
  it('shows loading placeholders without displaying unavailable results prematurely', () => {
    getState.mockReturnValue({ data: undefined, isLoading: true });
    getTransitions.mockReturnValue({ data: undefined, isLoading: true });
    getDataQuality.mockReturnValue({ data: undefined, isLoading: true });
    useOperatingDurationMock.mockReturnValue({ data: undefined, isLoading: true });
    renderTab();
    expect(screen.queryByTestId('diagnostics-state-chip')).toBeNull();
    expect(screen.queryByTestId('diagnostics-data-quality')).toBeNull();
    expect(screen.queryByTestId('diagnostics-transitions')).toBeNull();
    expect(screen.queryByTestId('diagnostics-unattributed-unavailable')).toBeNull();
    expect(screen.getByTestId('diagnostics-run-verification')).toBeInTheDocument();
  });

  it('reports clean tracking, empty history and an inconsistent verification result', () => {
    getState.mockReturnValue({ data: { state: 'idle' }, isLoading: false });
    getTransitions.mockReturnValue({ data: { items: [], totalIntervals: 0 }, isLoading: false });
    getDataQuality.mockReturnValue({ data: { trackingConfigured: true, issues: [] }, isLoading: false });
    verifyTimeline.mockReturnValue({
      data: {
        consistent: false,
        recomputedOperatingDurationMs: MINUTE,
        reportedOperatingDurationMs: 0,
        intervalCount: 1,
        checks: [{ name: 'operating-duration-matches', passed: false, detail: 'Duration mismatch' }],
      },
      isFetching: false,
      refetch: vi.fn(),
    });
    renderTab();
    expect(screen.getByTestId('diagnostics-state-chip')).toHaveTextContent('Idle');
    expect(screen.getByTestId('diagnostics-data-quality')).toHaveTextContent(
      'No data-quality issues found in the scanned window.',
    );
    expect(screen.getByTestId('diagnostics-verification')).toHaveTextContent('Duration mismatch');
    expect(screen.queryByTestId('diagnostics-transitions')).toBeNull();
  });
  it('shows a failed first page of transitions as an error with a retry, not as an empty history', async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    getTransitions.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch,
    });
    renderTab();
    const section = screen.getByTestId('diagnostics-transitions');
    expect(section).not.toHaveTextContent('No transitions recorded yet.');
    // No count to page through without a response.
    expect(within(section).queryByRole('button', { name: 'Next' })).toBeNull();
    await user.click(within(section).getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalled();
  });
  it('sorts the transitions by timestamp on the server, oldest first on the first press', async () => {
    const user = userEvent.setup();
    renderTab('/?transitions.page=2');
    expect(getTransitions).toHaveBeenLastCalledWith({
      path: { resourceId: 11 },
      query: { page: 2, limit: 10, ...sorted('desc') },
    });
    await user.click(screen.getByRole('columnheader', { name: 'Timestamp' }));
    expect(getTransitions).toHaveBeenLastCalledWith({
      path: { resourceId: 11 },
      query: { page: 1, limit: 10, ...sorted('asc') },
    });
  });

  it('pages through transitions and changes the attribution range', async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(getTransitions).toHaveBeenLastCalledWith({
      path: { resourceId: 11 },
      query: { page: 2, limit: 10, ...sorted('desc') },
    });
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(getTransitions).toHaveBeenLastCalledWith({
      path: { resourceId: 11 },
      query: { page: 1, limit: 10, ...sorted('desc') },
    });
    await user.click(screen.getByRole('button', { name: /Range$/ }));
    await user.click(await screen.findByRole('option', { name: 'Last 7 days' }));
    const bounds = useOperatingDurationMock.mock.calls.at(-1)?.[2];
    expect(bounds.end.getTime() - bounds.start.getTime()).toBe(7 * 24 * 60 * MINUTE);
    expect(verifyTimeline).toHaveBeenLastCalledWith(
      expect.anything(),
      undefined,
      expect.objectContaining({ enabled: false }),
    );
  });

  it.each([7, 30, 90])('asks for the last %d days when that range is chosen', async (days) => {
    const user = userEvent.setup();
    renderTab();
    // Away from the default first, so that choosing 30 days is a change too.
    for (const other of [days === 7 ? 90 : 7, days]) {
      await user.click(screen.getByRole('button', { name: /Range$/ }));
      await user.click(await screen.findByRole('option', { name: `Last ${other} days` }));
    }

    for (const hook of [verifyTimeline, getDataQuality]) {
      const [{ path, query }] = hook.mock.calls.at(-1) as [{ path: object; query: { from: string; to: string } }];
      expect(path).toEqual({ resourceId: 11 });
      expect(Date.parse(query.to) - Date.parse(query.from)).toBe(days * 24 * 60 * MINUTE);
    }
  });
});
