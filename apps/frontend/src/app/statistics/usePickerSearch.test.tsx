import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { usePickerSearch } from './usePickerSearch';

const list = {
  isLoading: false,
  isError: false,
  isFetchNextPageError: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  refetch: vi.fn(),
  fetchNextPage: vi.fn(),
};

it('keeps a pick that the URL does not show yet, so the next one adds to it', () => {
  const onChange = vi.fn();
  const { result, rerender } = renderHook(({ ids }) => usePickerSearch(ids, onChange), {
    initialProps: { ids: [] as number[] },
  });
  act(() => result.current.pickerProps(list).onOpenChange(true));
  act(() => result.current.pickerProps(list).onChange([4]));

  // The URL changes in a transition: the picker is asked again before it does.
  expect(result.current.selectedIds).toEqual([4]);

  rerender({ ids: [4] });
  expect(result.current.selectedIds).toEqual([4]);
  // Going back takes the pick away again.
  rerender({ ids: [] });
  expect(result.current.selectedIds).toEqual([]);
});
