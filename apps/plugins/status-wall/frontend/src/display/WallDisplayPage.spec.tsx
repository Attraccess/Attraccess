// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WallDisplayPage } from './WallDisplayPage';

const api = vi.hoisted(() => ({ getWallSnapshot: vi.fn() }));
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getWallSnapshot: api.getWallSnapshot,
  wallEventsUrl: (token: string) => `http://api.test/api/status-wall/public/${token}/events`,
  imageSrc: (url: string) => `http://api.test${url}`,
}));

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  listeners = new Map<string, () => void>();
  closed = false;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
  close() {
    this.closed = true;
  }
}

class FakeResizeObserver {
  observe = vi.fn();
  disconnect = vi.fn();
}

const wall = {
  name: 'Workshop hall',
  generatedAt: '2026-11-21T10:00:00.000Z',
  tiles: [{ id: 1, name: 'Laser', imageUrl: null, state: 'ready', since: null }],
};

function renderAt(token: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/status-wall/${token}`]}>
        <Routes>
          <Route path="/status-wall/:token" element={<WallDisplayPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('WallDisplayPage', () => {
  it('shows every resource in its state, with a count per state, and listens for changes', async () => {
    api.getWallSnapshot.mockResolvedValue({
      name: 'Workshop hall',
      generatedAt: '2026-11-21T10:00:00.000Z',
      tiles: [
        { id: 1, name: 'Laser', imageUrl: '/cdn/resources/1/original/laser.webp', state: 'in-use', since: null },
        { id: 2, name: 'Lathe', imageUrl: null, state: 'maintenance', since: null },
        { id: 3, name: 'Drill', imageUrl: null, state: 'ready', since: null },
        { id: 4, name: 'Saw', imageUrl: null, state: 'ready', since: null },
      ],
    });

    renderAt('secret-token-0123456789');

    expect(await screen.findByText('Workshop hall')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="status-wall-tile-1"]')).toHaveAttribute('data-state', 'in-use');
    expect(document.querySelector('[data-cy="status-wall-tile-2"]')).toHaveAttribute('data-state', 'maintenance');
    expect(document.querySelector('[data-cy="status-wall-count-ready"]')).toHaveTextContent('2');
    expect(document.querySelector('[data-cy="status-wall-count-in-use"]')).toHaveTextContent('1');
    expect(document.querySelector('[data-cy="status-wall-count-maintenance"]')).toHaveTextContent('1');
    expect(document.querySelector('img')).toHaveAttribute('src', 'http://api.test/cdn/resources/1/original/laser.webp');
    expect(api.getWallSnapshot).toHaveBeenCalledWith('secret-token-0123456789');
    expect(FakeEventSource.instances.map((source) => source.url)).toContain(
      'http://api.test/api/status-wall/public/secret-token-0123456789/events',
    );
  });

  it('explains a link that is no longer valid and stops listening', async () => {
    api.getWallSnapshot.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));

    renderAt('old-token-0123456789abc');

    expect(await screen.findByText('This link is no longer valid')).toBeInTheDocument();
    expect(FakeEventSource.instances.every((source) => source.closed)).toBe(true);
  });

  it('shows the machines at their full size once the link works again', async () => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(800);
    // As in a browser: an element taken off the page is reported as 0 x 0.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private timer?: ReturnType<typeof setInterval>;
        constructor(private readonly report: () => void) {}
        observe(element: Element) {
          this.timer = setInterval(() => {
            if (element.isConnected) return;
            Object.defineProperties(element, { clientWidth: { value: 0 }, clientHeight: { value: 0 } });
            this.report();
          }, 100);
        }
        disconnect() {
          clearInterval(this.timer);
        }
      },
    );
    try {
      api.getWallSnapshot.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
      renderAt('late-token-0123456789ab');
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(screen.getByText('This link is no longer valid')).toBeInTheDocument();

      api.getWallSnapshot.mockResolvedValue(wall);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      const grid = document.querySelector('[data-cy="status-wall-tile-1"]')?.parentElement;
      expect(grid?.style.gridTemplateColumns).toMatch(/^repeat\(1, [1-9]\d+px\)$/);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('says that it has no connection, not that the wall is empty, before it was ever loaded', async () => {
    api.getWallSnapshot.mockRejectedValue(new TypeError('Failed to fetch'));
    vi.useFakeTimers();
    try {
      renderAt('offline-token-01234567');
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(document.querySelector('[data-cy="status-wall-offline"]')).toBeInTheDocument();
      expect(document.querySelector('[data-cy="status-wall-empty"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
