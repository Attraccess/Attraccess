import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useLastQueryError } from './useLastQueryError';

const failure = new TypeError('Failed to fetch');

it('keeps the error while a query without data fetches again, and drops it once data arrives', () => {
  const view = renderHook(({ error, hasData }) => useLastQueryError(error, hasData, 7), {
    initialProps: { error: failure as unknown, hasData: false },
  });
  expect(view.result.current).toBe(failure);

  // TanStack Query clears `error` while it retries a query that has no data.
  view.rerender({ error: null, hasData: false });
  expect(view.result.current).toBe(failure);

  view.rerender({ error: null, hasData: true });
  expect(view.result.current).toBeNull();

  view.rerender({ error: null, hasData: false });
  expect(view.result.current).toBeNull();
});

it('drops the kept error when the query changes', () => {
  const view = renderHook(({ error, id }) => useLastQueryError(error, false, id), {
    initialProps: { error: failure as unknown, id: 7 },
  });
  view.rerender({ error: null, id: 8 });
  expect(view.result.current).toBeNull();
});

it('keeps nothing for a failed refetch while data is present', () => {
  const view = renderHook(({ error, hasData }) => useLastQueryError(error, hasData, 7), {
    initialProps: { error: failure as unknown, hasData: true },
  });
  expect(view.result.current).toBeNull();
  // The data is dropped later (for example by resetQueries): a spinner, not the old error.
  view.rerender({ error: null, hasData: false });
  expect(view.result.current).toBeNull();
});
