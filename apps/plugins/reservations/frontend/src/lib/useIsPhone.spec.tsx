import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useIsPhone } from './useIsPhone';

/** A viewport `width` px wide: answers the host's rem query (16 px per rem) and nothing else. */
function stubViewport(width: number) {
  const listeners = new Set<() => void>();
  const viewport = { width };
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      const match = /^\(max-width: ([\d.]+)rem\)$/.exec(query);
      if (!match) throw new Error(`unexpected media query ${query}`);
      return viewport.width <= Number(match[1]) * 16;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next: number) => {
    viewport.width = next;
    listeners.forEach((listener) => listener());
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useIsPhone', () => {
  it('treats a 700 px viewport as a phone, like the resource page that shows the section in its sheet', () => {
    stubViewport(700);
    expect(renderHook(() => useIsPhone()).result.current).toBe(true);
  });

  it('is not a phone from 768 px on, and follows the viewport as it changes', () => {
    const resize = stubViewport(768);
    const { result } = renderHook(() => useIsPhone());
    expect(result.current).toBe(false);
    act(() => resize(767));
    expect(result.current).toBe(true);
  });
});
