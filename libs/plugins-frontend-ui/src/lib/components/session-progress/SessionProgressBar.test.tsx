import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { SessionProgressBar } from './SessionProgressBar';

const NOW = new Date('2026-06-10T12:00:00Z');
const start = new Date(NOW.getTime() - 30 * 60_000);
const end = new Date(NOW.getTime() + 90 * 60_000);

describe('SessionProgressBar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('is a labelled progressbar showing the share that has passed and the time that is left', () => {
    render(<SessionProgressBar startedAt={start} endsAt={end} label="Time until automatic stop" />);
    const bar = screen.getByRole('progressbar', { name: 'Time until automatic stop' });
    expect(bar).toHaveAttribute('aria-valuenow', '25');
    // The value text answers the label: what is left, not the share that has passed.
    expect(bar.getAttribute('aria-valuetext')).toMatch(/1\s*h.*30\s*min|1\s*h.*30\s*m/);
  });

  it('moves the fill with a transform, not its width', () => {
    render(<SessionProgressBar startedAt={start} endsAt={end} label="x" />);
    const fill = document.querySelector<HTMLElement>('[data-cy="session-progress-fill"]');
    // The style object shortens the number, as browsers do.
    expect(fill?.style.transform).toBe('translateX(-75%)');
    expect(fill?.style.width).toBe('');
  });

  it('can be decorative when adjacent text says it, and follows an extended end', () => {
    const { container, rerender } = render(<SessionProgressBar startedAt={start} endsAt={end} label="x" decorative />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    // 30 of 240 minutes: exactly 12.5 %, on a rounding boundary. The frozen clock keeps it there on every run.
    rerender(<SessionProgressBar startedAt={start} endsAt={new Date(end.getTime() + 120 * 60_000)} label="x" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '13');
    rerender(<SessionProgressBar startedAt={start} endsAt={new Date(end.getTime() + 150 * 60_000)} label="x" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '11');
  });
});
