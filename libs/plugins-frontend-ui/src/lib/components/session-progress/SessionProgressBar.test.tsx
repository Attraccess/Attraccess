import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { SessionProgressBar } from './SessionProgressBar';

const start = new Date(Date.now() - 30 * 60_000);
const end = new Date(Date.now() + 90 * 60_000);

describe('SessionProgressBar', () => {
  it('is a labelled progressbar showing the share of the session that has passed', () => {
    render(<SessionProgressBar startedAt={start} endsAt={end} label="Time until automatic stop" />);
    const bar = screen.getByRole('progressbar', { name: 'Time until automatic stop' });
    expect(bar).toHaveAttribute('aria-valuenow', '25');
  });

  it('can be decorative when adjacent text says it, and follows an extended end', () => {
    const { container, rerender } = render(<SessionProgressBar startedAt={start} endsAt={end} label="x" decorative />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    rerender(<SessionProgressBar startedAt={start} endsAt={new Date(end.getTime() + 120 * 60_000)} label="x" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '13');
  });
});
