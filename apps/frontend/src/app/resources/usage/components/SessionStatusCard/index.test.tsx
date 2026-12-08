import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SessionStatusCard } from '.';
import { FramedSessionContext } from './framedSessionContext';

const card = (
  <SessionStatusCard accent="success" statusLabel="Running" data-cy="session">
    body
  </SessionStatusCard>
);

describe('SessionStatusCard', () => {
  it('draws its own card when nothing frames it', () => {
    const { container } = render(card);

    expect(container.querySelector('[data-cy="session"]')).toHaveClass('border-l-4');
    expect(screen.getByText('Running')).toBeInTheDocument();
  });

  it('draws no second box inside a framing card', () => {
    const { container } = render(<FramedSessionContext.Provider value>{card}</FramedSessionContext.Provider>);

    expect(container.querySelector('[data-cy="session"]')).not.toHaveClass('border-l-4');
    expect(screen.getByText('body')).toBeInTheDocument();
  });
});
