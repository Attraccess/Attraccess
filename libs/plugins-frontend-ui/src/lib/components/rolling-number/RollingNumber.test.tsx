import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { RollingNumber } from './RollingNumber';

describe('RollingNumber', () => {
  it('exposes the plain number once and hides the digit strips', () => {
    const { container } = render(<RollingNumber value={42} />);
    expect(screen.getByText('42')).toHaveClass('sr-only');
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(container.querySelectorAll('.motion-roll-strip')).toHaveLength(2);
  });

  it('moves the strips to the new digits', () => {
    const { container, rerender } = render(<RollingNumber value={3} />);
    const strip = () => container.querySelector<HTMLElement>('.motion-roll-strip');
    expect(strip()?.style.translate).toContain('-30%');
    rerender(<RollingNumber value={7} />);
    expect(strip()?.style.translate).toContain('-70%');
  });
});
