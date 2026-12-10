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
    const { container } = render(
      <FramedSessionContext.Provider value={true}>
        {card}
      </FramedSessionContext.Provider>,
    );

    expect(container.querySelector('[data-cy="session"]')).not.toHaveClass('border-l-4');
    expect(screen.getByText('body')).toBeInTheDocument();
    // Without repeatsPageStatus the chip carries its own information and stays.
    expect(screen.getByText('Running')).toBeInTheDocument();
  });

  it('leaves out a chip that repeats the status the page already shows', () => {
    const framed = (repeatsPageStatus?: boolean) => (
      <FramedSessionContext.Provider value={true}>
        <SessionStatusCard
          accent="success"
          statusLabel="Running"
          chipDataCy="chip"
          repeatsPageStatus={repeatsPageStatus}
        >
          body
        </SessionStatusCard>
      </FramedSessionContext.Provider>
    );
    const { container, rerender } = render(framed(true));

    expect(container.querySelector('[data-cy="chip"]')).toBeNull();
    expect(screen.getByText('body')).toBeInTheDocument();

    // A chip with its own information, such as the parallel session count, stays.
    rerender(framed());
    expect(container.querySelector('[data-cy="chip"]')).toHaveTextContent('Running');
  });
});
