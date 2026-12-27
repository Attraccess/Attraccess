import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSessionFlow } from './useSessionFlow';

it('is free again after a flow that failed', async () => {
  const { result } = renderHook(() => useSessionFlow<'start'>());
  await act(() => expect(result.current.run('start', () => Promise.reject(new Error('broken')))).rejects.toThrow());
  expect(result.current).toMatchObject({ running: null, isBusy: false });
  const next = vi.fn(async () => undefined);
  await act(() => result.current.run('start', next));
  expect(next).toHaveBeenCalledOnce();
});

it('ignores a press while something else blocks it', async () => {
  const { result } = renderHook(() => useSessionFlow<'start'>(true));
  const flow = vi.fn(async () => undefined);
  await act(() => result.current.run('start', flow));
  expect(flow).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ running: null, isBusy: true });
});
