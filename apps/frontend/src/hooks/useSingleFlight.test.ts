import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSingleFlight } from './useSingleFlight';

it('gives a second press the running request, and starts a new one only after it', async () => {
  let finish!: (value: string) => void;
  const start = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
  const { result } = renderHook(() => useSingleFlight());

  const first = result.current(start);
  const second = result.current(start);
  expect(start).toHaveBeenCalledTimes(1);

  finish('done');
  await expect(Promise.all([first, second])).resolves.toEqual(['done', 'done']);
  void result.current(start);
  expect(start).toHaveBeenCalledTimes(2);
});

it('resolves to undefined when the request fails, and allows another try', async () => {
  const { result } = renderHook(() => useSingleFlight());

  await expect(result.current(() => Promise.reject(new Error('offline')))).resolves.toBeUndefined();
  await expect(result.current(async () => 'done')).resolves.toBe('done');
});
