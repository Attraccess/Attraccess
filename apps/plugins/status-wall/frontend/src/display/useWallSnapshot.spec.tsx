// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWallSnapshot } from './useWallSnapshot';

const api = vi.hoisted(() => ({ getWallSnapshot: vi.fn() }));
vi.mock('../api', () => ({
  getWallSnapshot: api.getWallSnapshot,
  wallEventsUrl: (token: string) => `/events/${token}`,
}));

const POLL = 60_000;
const wall = { name: 'Hall', generatedAt: '2026-11-21T10:00:00.000Z', tiles: [] };
const failure = (status: number) => Object.assign(new Error(`status ${status}`), { status });

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  static get live() {
    return FakeEventSource.instances.filter((source) => source.readyState !== FakeEventSource.CLOSED);
  }
  readyState = FakeEventSource.CONNECTING;
  private readonly listeners = new Map<string, () => void>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  change() {
    this.listeners.get('changed')?.();
  }
  open() {
    this.readyState = FakeEventSource.OPEN;
    this.listeners.get('open')?.();
  }
  /** `CONNECTING`: the browser reconnects on its own. `CLOSED`: it gave up after an answer other than 200. */
  fail(readyState: number) {
    this.readyState = readyState;
    this.listeners.get('error')?.();
  }
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const latest = () => FakeEventSource.instances[FakeEventSource.instances.length - 1];

function show(token = 'token-a') {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ current }) => useWallSnapshot(current), { wrapper, initialProps: { current: token } });
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  api.getWallSnapshot.mockReset().mockResolvedValue(wall);
});

afterEach(() => {
  cleanup();
  // TanStack Query remembers the network state across tests.
  window.dispatchEvent(new Event('online'));
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useWallSnapshot polling', () => {
  it('keeps a shown wall through two 404 polls and carries on with the next success', async () => {
    const { result } = show();
    await advance(0);
    api.getWallSnapshot.mockRejectedValue(failure(404));
    await advance(2 * POLL);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(3);
    expect(result.current).toMatchObject({ gone: false, isError: true, data: wall });

    api.getWallSnapshot.mockResolvedValue({ ...wall, name: 'Back' });
    await advance(POLL);
    expect(result.current).toMatchObject({ gone: false, isError: false, data: { name: 'Back' } });

    // The success started the count again.
    api.getWallSnapshot.mockRejectedValue(failure(404));
    await advance(2 * POLL);
    expect(result.current.gone).toBe(false);
  });

  it('gives a shown wall up after three 404 polls in a row, and brings it back with the next success', async () => {
    const { result } = show();
    await advance(0);
    api.getWallSnapshot.mockRejectedValue(failure(404));
    await advance(3 * POLL);
    expect(result.current.gone).toBe(true);
    expect(FakeEventSource.live).toHaveLength(0);

    api.getWallSnapshot.mockResolvedValue(wall);
    await advance(POLL);
    expect(result.current).toMatchObject({ gone: false, isError: false });
    expect(FakeEventSource.live).toHaveLength(1);
  });

  it('gives a link that never worked up at once, and still picks it up when it starts to work', async () => {
    api.getWallSnapshot.mockRejectedValue(failure(404));
    const { result } = show();
    await advance(0);
    expect(result.current.gone).toBe(true);
    await advance(5 * POLL);
    expect(result.current.gone).toBe(true);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(6);

    api.getWallSnapshot.mockResolvedValue(wall);
    await advance(POLL);
    expect(result.current).toMatchObject({ gone: false, data: wall });
  });

  it('only takes the wall itself as proof that a link works again, but starts afresh for another link', async () => {
    api.getWallSnapshot.mockRejectedValue(failure(404));
    const { result, rerender } = show();
    await advance(0);
    api.getWallSnapshot.mockRejectedValue(failure(502));
    await advance(POLL + 10_000);
    expect(result.current.gone).toBe(true);

    rerender({ current: 'token-b' });
    expect(result.current.gone).toBe(false);
    await advance(POLL);
    expect(result.current.gone).toBe(false);
  });

  it('does not count refetches between two polls, nor polls that failed in another way', async () => {
    const { result } = show();
    await advance(0);
    api.getWallSnapshot.mockRejectedValue(failure(404));
    for (let i = 0; i < 4; i++) {
      await act(async () => void (await result.current.refetch()));
      await advance(1000);
    }
    expect(result.current.gone).toBe(false);
    await advance(POLL);
    api.getWallSnapshot.mockRejectedValue(failure(502));
    await advance(POLL + 10_000);
    api.getWallSnapshot.mockRejectedValue(failure(404));
    await advance(2 * POLL);
    expect(result.current.gone).toBe(false);
    await advance(POLL);
    expect(result.current.gone).toBe(true);
  });

  it('reports a screen that lost its own network, and catches up as soon as it is back', async () => {
    const { result } = show();
    await advance(0);

    act(() => void window.dispatchEvent(new Event('offline')));
    api.getWallSnapshot.mockRejectedValue(new TypeError('Failed to fetch'));
    await advance(POLL + 10_000);
    expect(result.current).toMatchObject({ isError: true, gone: false, data: wall });

    api.getWallSnapshot.mockClear().mockResolvedValue(wall);
    act(() => void window.dispatchEvent(new Event('online')));
    await advance(0);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current.isError).toBe(false);
  });
});

describe('useWallSnapshot live updates', () => {
  it('refetches once for a burst of reported changes', async () => {
    show();
    await advance(0);
    latest().open();
    latest().change();
    await advance(400);
    latest().change();
    await advance(499);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(2);
  });

  it('closes a stream it opened again when the page closes', async () => {
    const { unmount } = show();
    await advance(0);
    latest().fail(FakeEventSource.CLOSED);
    await advance(5000);
    latest().open();
    unmount();
    expect(FakeEventSource.live).toHaveLength(0);
  });

  it('opens a stream the browser gave up on again, and refetches once', async () => {
    show();
    await advance(0);
    latest().open();
    await advance(1000);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(1);

    latest().fail(FakeEventSource.CLOSED);
    await advance(5000);
    expect(FakeEventSource.instances).toHaveLength(2);
    latest().open();
    await advance(1000);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.live).toHaveLength(1);
  });

  it('waits longer after every failure, at most a minute, and starts over after a success', async () => {
    show();
    await advance(0);
    for (const seconds of [5, 10, 20, 40, 60, 60]) {
      const opened = FakeEventSource.instances.length;
      latest().fail(FakeEventSource.CLOSED);
      await advance(seconds * 1000 - 1);
      expect(FakeEventSource.instances).toHaveLength(opened);
      await advance(1);
      expect(FakeEventSource.instances).toHaveLength(opened + 1);
    }
    latest().open();
    const opened = FakeEventSource.instances.length;
    latest().fail(FakeEventSource.CLOSED);
    await advance(5000);
    expect(FakeEventSource.instances).toHaveLength(opened + 1);
  });

  it("leaves the browser's own reconnect alone and refetches once after it", async () => {
    show();
    await advance(0);
    latest().open();
    latest().fail(FakeEventSource.CONNECTING);
    latest().fail(FakeEventSource.CONNECTING);
    await advance(30_000);
    expect(FakeEventSource.instances).toHaveLength(1);
    latest().open();
    await advance(1000);
    expect(api.getWallSnapshot).toHaveBeenCalledTimes(2);
  });

  it('leaves no stream or timer behind when the page closes or shows another wall', async () => {
    const { rerender, unmount } = show();
    await advance(0);
    latest().fail(FakeEventSource.CLOSED);
    rerender({ current: 'token-b' });
    await advance(10_000);
    expect(FakeEventSource.instances.map((source) => source.url)).toEqual(['/events/token-a', '/events/token-b']);

    latest().fail(FakeEventSource.CLOSED);
    unmount();
    await advance(POLL);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.live).toHaveLength(0);
  });
});
