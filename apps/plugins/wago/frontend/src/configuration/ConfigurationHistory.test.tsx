import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ConfigurationHistory } from './ConfigurationHistory';

const page = (offset: number) =>
  Array.from({ length: offset === 0 ? 20 : 0 }, (_, index) => ({
    revision: 20 - index,
    state: 'applied',
    errors: null,
    publishedAt: '2027-01-01T00:00:00.000Z',
  }));

vi.mock('../api/queries', () => ({
  useConfigurationRevisionsQuery: (_id: number, offset: number) => ({
    data: { revisions: page(offset) },
    isPending: false,
    isError: false,
  }),
  useRestoreRevisionMutation: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
}));

afterEach(cleanup);

it('does not claim there are no versions on the page after exactly one full page', () => {
  render(
    <MemoryRouter>
      <ConfigurationHistory controllerId={1} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: /older/i }));
  expect(screen.getByText(/noOlder|No older versions/)).toBeInTheDocument();
  expect(screen.queryByText('No versions yet.')).not.toBeInTheDocument();
});
