// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatterApiError } from './matterApi';
import { LIVE_RETRY_MS, useMatterQuery, type MatterQueryOptions } from './useMatterQuery';

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

type Options = Partial<MatterQueryOptions<string>> & { queryFn: () => Promise<string> };
const render = (options: Options, enabled = true) =>
  renderHook(({ on, opts }) => useMatterQuery<string>({ queryKey: ['test', 'a'], enabled: on, ...opts }), {
    wrapper,
    initialProps: { on: enabled, opts: options },
  });

beforeEach(() => {
  client = new QueryClient();
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});

describe('useMatterQuery', () => {
  it('loads once enabled, and never before: no request is sent that would be refused', async () => {
    const load = vi.fn(async () => 'data');
    const { result, rerender } = render({ queryFn: load }, false);
    expect(result.current.loading).toBe(false);
    expect(load).not.toHaveBeenCalled();
    rerender({ on: true, opts: { queryFn: load } });
    await waitFor(() => expect(result.current.data).toBe('data'));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good data when a refetch fails, and reports the error', async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('first')
      .mockRejectedValueOnce(new Error('later failure'));
    const { result } = render({ queryFn: load });
    await waitFor(() => expect(result.current.data).toBe('first'));
    await act(async () => {
      expect(await result.current.refetch()).toBeNull();
    });
    await waitFor(() => expect(result.current.error).toBe('later failure'));
    expect(result.current.data).toBe('first');
    expect(result.current.loading).toBe(false);
  });

  it('never leaves an empty error: a response without a message says its status', async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValue(new MatterApiError('', 502, null));
    const { result } = render({ queryFn: load });
    await waitFor(() => expect(result.current.error).toBe('HTTP 502'));
  });

  it('reads again when the query key changes', async () => {
    const { result, rerender } = renderHook(
      ({ id }) => useMatterQuery<string>({ queryKey: ['test', id], queryFn: () => Promise.resolve(id), enabled: true }),
      { wrapper, initialProps: { id: 'a' } },
    );
    await waitFor(() => expect(result.current.data).toBe('a'));
    rerender({ id: 'b' });
    await waitFor(() => expect(result.current.data).toBe('b'));
  });

  it('shares one request between components that read the same key', async () => {
    const load = vi.fn(async () => 'data');
    const first = render({ queryFn: load });
    const second = render({ queryFn: load });
    await waitFor(() => expect(second.result.current.data).toBe('data'));
    expect(first.result.current.data).toBe('data');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows the answer of the newest read when an older one answers later', async () => {
    const answers: ((value: string) => void)[] = [];
    const load = vi.fn(() => new Promise<string>((resolve) => answers.push(resolve)));
    const { result } = render({ queryFn: load });
    act(() => answers[0]('first'));
    await waitFor(() => expect(result.current.data).toBe('first'));
    act(() => void result.current.refetch());
    act(() => void result.current.refetch());
    expect(load).toHaveBeenCalledTimes(3);
    act(() => answers[2]('new'));
    act(() => answers[1]('old'));
    await waitFor(() => expect(result.current.data).toBe('new'));
    await act(async () => undefined);
    expect(result.current.data).toBe('new');
  });

  it('fails, and shows that, while the browser is offline instead of waiting for the network', async () => {
    onlineManager.setOnline(false);
    const load = vi.fn<() => Promise<string>>().mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = render({ queryFn: load, live: true });
    await waitFor(() => expect(result.current.error).toBe('Failed to fetch'));
    expect(load).toHaveBeenCalledTimes(1);
  });

  describe('a live read that fails', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

    it('shows its error at once, drops the data, and is tried again by itself until it can be read', async () => {
      const load = vi
        .fn<() => Promise<string>>()
        .mockResolvedValueOnce('devices')
        .mockRejectedValueOnce(new MatterApiError('Raw.', 503, 'storage_unavailable'))
        .mockRejectedValueOnce(new MatterApiError('Raw.', 503, 'storage_unavailable'))
        .mockResolvedValue('devices again');
      const { result } = render({ queryFn: load, live: true });
      await waitFor(() => expect(result.current.data).toBe('devices'));
      await act(async () => void (await result.current.refetch()));
      await waitFor(() => expect(result.current.error).toBe('Raw.'));
      expect(result.current.data).toBeNull();
      expect(load).toHaveBeenCalledTimes(2);
      await act(async () => vi.advanceTimersByTimeAsync(LIVE_RETRY_MS));
      await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
      // The retry is no reload: the error stays and no spinner replaces it.
      expect(result.current.error).toBe('Raw.');
      expect(result.current.loading).toBe(false);
      await act(async () => vi.advanceTimersByTimeAsync(LIVE_RETRY_MS));
      await waitFor(() => expect(result.current.data).toBe('devices again'));
      expect(result.current.error).toBeNull();
      await act(async () => vi.advanceTimersByTimeAsync(LIVE_RETRY_MS * 3));
      expect(load).toHaveBeenCalledTimes(4);
    });

    it('shows no spinner and keeps its error while a first read that failed is tried again', async () => {
      let answer: (value: string) => void = () => undefined;
      const load = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new MatterApiError('Raw.', 503, 'x'))
        .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
      const { result } = render({ queryFn: load, live: true });
      await waitFor(() => expect(result.current.error).toBe('Raw.'));
      await act(async () => vi.advanceTimersByTimeAsync(LIVE_RETRY_MS));
      await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
      expect(result.current.loading).toBe(false);
      expect(result.current.error).toBe('Raw.');
      await act(async () => answer('back'));
      await waitFor(() => expect(result.current.data).toBe('back'));
      expect(result.current.error).toBeNull();
    });

    it.each([400, 403, 404])('is not asked again when the answer cannot change (HTTP %i)', async (status) => {
      const load = vi.fn<() => Promise<string>>().mockRejectedValue(new MatterApiError('Raw.', status, 'x'));
      const { result } = render({ queryFn: load, live: true });
      await waitFor(() => expect(result.current.error).not.toBeNull());
      await act(async () => vi.advanceTimersByTimeAsync(LIVE_RETRY_MS * 3));
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('stops the poll that its dropped data asked for after a final answer', async () => {
      const load = vi
        .fn<() => Promise<string>>()
        .mockResolvedValueOnce('fresh')
        .mockRejectedValue(new MatterApiError('Gone.', 404, 'node_not_found'));
      const { result } = render({ queryFn: load, live: true, pollMs: (data) => (data === 'fresh' ? 60_000 : false) });
      await waitFor(() => expect(result.current.data).toBe('fresh'));
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      await waitFor(() => expect(result.current.error).toBe('Gone.'));
      await act(async () => vi.advanceTimersByTimeAsync(60_000 * 3));
      expect(load).toHaveBeenCalledTimes(2);
    });

    it('is not tried again while the browser tab is hidden', async () => {
      const load = vi.fn<() => Promise<string>>().mockRejectedValue(new MatterApiError('Raw.', 503, 'x'));
      const { result } = render({ queryFn: load, live: true });
      await waitFor(() => expect(result.current.error).not.toBeNull());
      act(() => focusManager.setFocused(false));
      await act(async () => vi.advanceTimersByTimeAsync(LIVE_RETRY_MS * 3));
      expect(load).toHaveBeenCalledTimes(1);
    });
  });

  it('is not repeated for a read that is not live', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const load = vi.fn<() => Promise<string>>().mockRejectedValue(new MatterApiError('Raw.', 503, 'x'));
    const { result } = render({ queryFn: load });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_RETRY_MS * 3));
    expect(load).toHaveBeenCalledTimes(1);
  });

  describe('a polled read', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

    it('is read every interval while the tab is visible, and once when it is visible again', async () => {
      const load = vi.fn(async () => 'data');
      const { result } = render({ queryFn: load, pollMs: 1_000 });
      await waitFor(() => expect(result.current.data).toBe('data'));
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(load).toHaveBeenCalledTimes(2);

      act(() => focusManager.setFocused(false));
      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      expect(load).toHaveBeenCalledTimes(2);
      act(() => focusManager.setFocused(true));
      await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
    });

    it('is not read on a window focus when it does not poll', async () => {
      const load = vi.fn(async () => 'data');
      const { result } = render({ queryFn: load });
      await waitFor(() => expect(result.current.data).toBe('data'));
      act(() => focusManager.setFocused(false));
      act(() => focusManager.setFocused(true));
      await act(async () => vi.advanceTimersByTimeAsync(10));
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('does not start a second request while one hangs, and fails the hung one after the timeout', async () => {
      const load = vi
        .fn<(signal?: AbortSignal) => Promise<string>>()
        .mockResolvedValueOnce('data')
        .mockImplementationOnce(() => new Promise(() => undefined))
        .mockResolvedValue('later');
      const { result } = render({ queryFn: load, pollMs: 1_000, timeoutMs: 2_500 });
      await waitFor(() => expect(result.current.data).toBe('data'));
      await act(async () => vi.advanceTimersByTimeAsync(2_000));
      expect(load).toHaveBeenCalledTimes(2);
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      await waitFor(() => expect(result.current.error).toBe('The request timed out.'));
      expect(load.mock.calls[1][0]?.aborted).toBe(true);
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      await waitFor(() => expect(result.current.data).toBe('later'));
      expect(result.current.error).toBeNull();
    });
  });
});
