import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusChip } from './index';

interface StatusQuery {
  data?: { status: string | null; activeSessionCount: number | null; maxParallelSessions: number };
  error?: unknown;
  isPending: boolean;
}

let query: StatusQuery;
const useGetResourceStatus = vi.fn((_options: unknown) => query);

const i18n = vi.hoisted(() => ({ language: 'en' }));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({
    t: (key: string, params?: { count: number; max: number }) => {
      if (i18n.language === 'de') return `de:${key}`;
      const dict: Record<string, string> = {
        'status.inUseCount': `In use ${params?.count}/${params?.max}`,
        'status.full': 'Full',
        'status.inUse': 'In Use',
        'status.available': 'Available',
        'status.maintenance': 'In Maintenance',
        'status.outOfOrder': 'Out of Order',
      };
      return dict[key] ?? key;
    },
  }),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ResourceStatus: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ResourceStatus,
  useGetResourceStatus: (options: unknown) => useGetResourceStatus(options),
}));

const answer = (status: string | null, activeSessionCount: number | null = 0, maxParallelSessions = 1) => {
  query = { data: { status, activeSessionCount, maxParallelSessions }, isPending: false };
};

describe('StatusChip', () => {
  beforeEach(() => {
    i18n.language = 'en';
    useGetResourceStatus.mockClear();
    answer('free');
  });

  it('reads only the status of its own resource', () => {
    render(<StatusChip resourceId={6} />);
    expect(useGetResourceStatus).toHaveBeenCalledWith({ path: { resourceId: 6 } });
  });

  it('shows nothing while the status read is pending, not a provisional Available', () => {
    query = { isPending: true };
    const { container } = render(<StatusChip resourceId={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing when the status read fails', () => {
    query = { isPending: false, error: new Error('boom') };
    const { container } = render(<StatusChip resourceId={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing when activity is hidden from the viewer (null status)', () => {
    answer(null, null);
    const { container } = render(<StatusChip resourceId={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows Available for a free resource', () => {
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Available')).toBeInTheDocument();
  });

  it('shows Out of Order, not Available, for an unhealthy resource', () => {
    answer('out_of_order');
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Out of Order')).toBeInTheDocument();
    expect(screen.queryByText('Available')).not.toBeInTheDocument();
  });

  it('shows In Maintenance during maintenance', () => {
    answer('maintenance');
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Maintenance')).toBeInTheDocument();
  });

  it('maintenance wins over an active session', () => {
    // The backend ranks maintenance first even with a session running; the chip shows what it answers.
    answer('maintenance', 1);
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Maintenance')).toBeInTheDocument();
    expect(screen.queryByText('In Use')).not.toBeInTheDocument();
  });

  it('keeps the plain In Use label at limit 1', () => {
    answer('in_use', 1, 1);
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Use')).toBeInTheDocument();
  });

  it('shows In Use without a count for the viewer own session on hidden activity', () => {
    answer('in_use', null, 3);
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Use')).toBeInTheDocument();
  });

  it('shows In use k/N while a parallel machine still has free slots', () => {
    answer('in_use', 2, 3);
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In use 2/3')).toBeInTheDocument();
  });

  it('shows Full when all parallel slots are taken', () => {
    answer('in_use', 3, 3);
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Full')).toBeInTheDocument();
  });

  it('shows Full when more sessions run than the limit allows', () => {
    answer('in_use', 4, 3);
    render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Full')).toBeInTheDocument();
  });

  it('shows the live dot only while a machine runs, in every in-use variant', () => {
    for (const [count, max] of [
      [1, 1],
      [2, 3],
      [3, 3],
    ]) {
      answer('in_use', count, max);
      const { container, unmount } = render(<StatusChip resourceId={1} />);
      expect(container.querySelector('.motion-live-dot')).not.toBeNull();
      expect(container.querySelector('.animate-pulse')).toBeNull();
      unmount();
    }
    answer('free');
    const { container } = render(<StatusChip resourceId={1} />);
    expect(container.querySelector('.motion-live-dot')).toBeNull();
  });

  it('pulses once when the displayed status changes, never on first render', () => {
    answer('free');
    const view = render(<StatusChip resourceId={1} />);
    expect(screen.getByText('Available')).not.toHaveAttribute('data-pulse');
    answer('in_use', 1, 1);
    view.rerender(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Use').closest('[data-pulse]')).toHaveAttribute('data-pulse', 'a');
  });

  it('pulses when the count of a parallel machine changes, but not on a language switch', () => {
    answer('in_use', 1, 3);
    const view = render(<StatusChip resourceId={1} />);
    answer('in_use', 2, 3);
    view.rerender(<StatusChip resourceId={1} />);
    expect(screen.getByText('In use 2/3').closest('[data-pulse]')).toHaveAttribute('data-pulse', 'a');

    i18n.language = 'de';
    view.rerender(<StatusChip resourceId={1} />);
    expect(screen.getByText('de:status.inUseCount').closest('[data-pulse]')).toHaveAttribute('data-pulse', 'a');
  });

  it('keeps the label in HeroUI label slot with and without the live dot, so the padding is the same', () => {
    answer('in_use', 1, 1);
    const view = render(<StatusChip resourceId={1} />);
    expect(screen.getByText('In Use')).toHaveAttribute('data-slot', 'chip-label');
    answer('free');
    view.rerender(<StatusChip resourceId={1} />);
    expect(screen.getByText('Available')).toHaveAttribute('data-slot', 'chip-label');
  });
});
