import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MotionSetting } from './motionSetting';
import { LEAVE_MS, useLeavingItems } from './useLeavingItems';

type Item = { id: string };
const list = (...ids: string[]): Item[] => ids.map((id) => ({ id }));

/** Rows as `id`, `id:leaving` or `id:entering`. */
function useRows(items: readonly Item[] | undefined, fresh: boolean) {
  'use no memo';
  // `fresh` passes a new array on every render, as a caller slicing query data inline does.
  const rows = useLeavingItems(fresh ? items?.slice() : items, (item) => item.id);
  return rows.map(({ item, leaving, entering }) => {
    if (leaving) return `${item.id}:leaving`;
    return entering ? `${item.id}:entering` : item.id;
  });
}

function setup(initial: readonly Item[] | undefined, { fresh = true, motion = 'calm' as MotionSetting } = {}) {
  localStorage.setItem('attraccess-motion', motion);
  return renderHook(({ items }: { items: readonly Item[] | undefined }) => useRows(items, fresh), {
    initialProps: { items: initial },
  });
}

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useLeavingItems', () => {
  it.each([
    ['a new array on every render', true],
    ['a stable array', false],
  ])('keeps a removed row leaving for LEAVE_MS, then drops it, with %s', (_, fresh) => {
    const { result, rerender } = setup(list('a', 'b'), { fresh });
    rerender({ items: list('a') });
    expect(result.current).toEqual(['a', 'b:leaving']);

    advance(LEAVE_MS - 1);
    expect(result.current).toEqual(['a', 'b:leaving']);
    advance(1);
    expect(result.current).toEqual(['a']);
  });

  it('empties the list once the last row has left', () => {
    const { result, rerender } = setup(list('a'));
    rerender({ items: [] });
    expect(result.current).toEqual(['a:leaving']);
    advance(LEAVE_MS);
    expect(result.current).toEqual([]);
  });

  it('drops a removed row at once at Off', () => {
    const { result, rerender } = setup(list('a', 'b'), { motion: 'off' });
    rerender({ items: list('a') });
    expect(result.current).toEqual(['a']);
  });

  it('drops the leaving rows when motion turns Off mid-collapse', () => {
    const { result, rerender } = setup(list('a', 'b'));
    rerender({ items: list('a') });
    act(() => {
      localStorage.setItem('attraccess-motion', 'off');
      window.dispatchEvent(new StorageEvent('storage', { key: 'attraccess-motion', newValue: 'off' }));
    });
    expect(result.current).toEqual(['a']);
  });

  it('restores a row that comes back while leaving, and keeps it', () => {
    const { result, rerender } = setup(list('a', 'b'));
    rerender({ items: list('a') });
    advance(LEAVE_MS / 2);
    rerender({ items: list('a', 'b') });
    expect(result.current).toEqual(['a', 'b']);
    advance(LEAVE_MS * 2);
    expect(result.current).toEqual(['a', 'b']);
  });

  it('times two removals in a row separately', () => {
    const { result, rerender } = setup(list('a', 'b', 'c'));
    rerender({ items: list('a', 'c') });
    advance(200);
    rerender({ items: list('a') });
    expect(result.current).toEqual(['a', 'b:leaving', 'c:leaving']);

    advance(LEAVE_MS - 200);
    expect(result.current).toEqual(['a', 'c:leaving']);
    advance(200);
    expect(result.current).toEqual(['a']);
  });

  it('keeps a leaving row at its place, so the rows around it do not jump', () => {
    const { result, rerender } = setup(list('a', 'b', 'c'));
    rerender({ items: list('a', 'c') });
    expect(result.current).toEqual(['a', 'b:leaving', 'c']);
    rerender({ items: list('a', 'c', 'd') });
    expect(result.current).toEqual(['a', 'b:leaving', 'c', 'd:entering']);
  });

  it('flags only rows added after the list loaded as entering, while they grow in', () => {
    const { result, rerender } = setup(undefined);
    expect(result.current).toEqual([]);
    rerender({ items: list('a', 'b') });
    expect(result.current).toEqual(['a', 'b']);

    rerender({ items: list('a', 'b', 'c') });
    expect(result.current).toEqual(['a', 'b', 'c:entering']);
    advance(LEAVE_MS);
    expect(result.current).toEqual(['a', 'b', 'c']);
  });

  it('grows in the first row added to a list that loaded empty', () => {
    const { result, rerender } = setup(undefined);
    rerender({ items: [] });
    rerender({ items: list('a') });
    expect(result.current).toEqual(['a:entering']);
    advance(LEAVE_MS);
    expect(result.current).toEqual(['a']);
  });

  it('does not flag the rows of the first render as entering, nor any row at Off', () => {
    expect(setup(list('a')).result.current).toEqual(['a']);
    cleanup();

    const { result, rerender } = setup(list('a'), { motion: 'off' });
    rerender({ items: list('a', 'b') });
    expect(result.current).toEqual(['a', 'b']);
  });

  it('renders the latest data of a row that stays', () => {
    localStorage.setItem('attraccess-motion', 'calm');
    const { result, rerender } = renderHook(({ items }) => useLeavingItems(items, (item) => item.id), {
      initialProps: { items: [{ id: 'a', name: 'Old' }] },
    });
    rerender({ items: [{ id: 'a', name: 'New' }] });
    expect(result.current.map(({ item }) => item.name)).toEqual(['New']);
  });
});
