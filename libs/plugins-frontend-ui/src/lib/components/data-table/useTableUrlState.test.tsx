// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { useTableUrlState } from './useTableUrlState';

afterEach(cleanup);

function SearchBox() {
  const state = useTableUrlState();
  const location = useLocation();
  return (
    <>
      <input aria-label="Search" value={state.query} onChange={(event) => state.setQuery(event.target.value)} />
      <output data-testid="location">{decodeURIComponent(location.search)}</output>
    </>
  );
}

/** A data router like the app's; `slowLoader` keeps each URL change pending a while, as a busy page does. */
function renderWithDataRouter(url = '/', slowLoader = false) {
  const loader = slowLoader ? () => new Promise((resolve) => setTimeout(() => resolve(null), 30)) : undefined;
  const router = createMemoryRouter([{ path: '/', element: <SearchBox />, loader }], { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}

const input = () => screen.getByLabelText('Search');

describe('useTableUrlState with a data router', () => {
  it('keeps every keystroke while the router has not committed the URL of the last one', async () => {
    renderWithDataRouter('/', true);
    await waitFor(() => expect(input()).toBeInTheDocument());

    await userEvent.type(input(), 'abcdef');

    expect(input()).toHaveValue('abcdef');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?q=abcdef'));
    expect(input()).toHaveValue('abcdef');
  });

  it('follows a search the URL changes from outside, such as back/forward', async () => {
    const router = renderWithDataRouter('/?q=first');
    expect(input()).toHaveValue('first');
    await act(() => router.navigate('/?q=second'));
    expect(input()).toHaveValue('second');
    await act(() => router.navigate(-1));
    expect(input()).toHaveValue('first');
  });
});
