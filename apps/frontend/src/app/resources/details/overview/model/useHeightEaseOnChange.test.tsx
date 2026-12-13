import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isRealChange, useHeightEaseOnChange } from './useHeightEaseOnChange';

describe('isRealChange', () => {
  it('ignores the first value and a value that only arrives after loading', () => {
    expect(isRealChange(undefined, 'available')).toBe(false);
    expect(isRealChange('available', undefined)).toBe(false);
    expect(isRealChange('available', 'available')).toBe(false);
    expect(isRealChange('available', 'inUse')).toBe(true);
  });
});

describe('useHeightEaseOnChange', () => {
  const animate = vi.fn();
  let height = 100;

  function element() {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetHeight', { get: () => height });
    el.animate = animate as never;
    return el;
  }

  beforeEach(() => {
    height = 100;
    animate.mockClear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  function setup(initial: string | undefined, enabled = true) {
    const el = element();
    const view = renderHook(({ kind, on }) => useHeightEaseOnChange(el, kind, on), {
      initialProps: { kind: initial, on: enabled },
    });
    return { el, ...view };
  }

  it('eases from the old to the new height when the trigger changes', () => {
    const { rerender } = setup('available');
    height = 160;
    rerender({ kind: 'inUse', on: true });
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0][0]).toEqual([
      { height: '100px', overflow: 'hidden' },
      { height: '160px', overflow: 'hidden' },
    ]);
  });

  it('does not animate the first value that arrives after loading', () => {
    const { rerender } = setup(undefined);
    height = 160;
    rerender({ kind: 'available', on: true });
    expect(animate).not.toHaveBeenCalled();
  });

  it('does not animate at motion Off or when the height did not change', () => {
    const off = setup('available', false);
    height = 160;
    off.rerender({ kind: 'inUse', on: false });
    const same = setup('available');
    same.rerender({ kind: 'inUse', on: true });
    expect(animate).not.toHaveBeenCalled();
  });

  it('starts observing when the element mounts after the first render', () => {
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
        disconnect = vi.fn();
      },
    );
    const el = element();
    const { rerender } = renderHook(({ target, kind }) => useHeightEaseOnChange(target, kind, true), {
      initialProps: { target: null as HTMLElement | null, kind: 'available' },
    });
    expect(observe).not.toHaveBeenCalled();
    rerender({ target: el, kind: 'available' });
    expect(observe).toHaveBeenCalledWith(el);
    height = 160;
    rerender({ target: el, kind: 'inUse' });
    expect(animate.mock.calls[0][0]).toEqual([
      { height: '100px', overflow: 'hidden' },
      { height: '160px', overflow: 'hidden' },
    ]);
  });
});
