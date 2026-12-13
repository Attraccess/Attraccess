import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKeepFocusInCard } from './useKeepFocusInCard';

describe('useKeepFocusInCard', () => {
  let card: HTMLDivElement;
  let button: HTMLButtonElement;
  let outside: HTMLInputElement;

  beforeEach(() => {
    vi.useFakeTimers();
    card = document.createElement('div');
    card.tabIndex = -1;
    button = document.createElement('button');
    card.append(button);
    outside = document.createElement('input');
    document.body.append(card, outside);
  });
  afterEach(() => {
    vi.useRealTimers();
    card.remove();
    outside.remove();
  });

  function setup(element: HTMLElement | null = card) {
    return renderHook(({ target, kind }) => useKeepFocusInCard(target, kind), {
      initialProps: { target: element, kind: 'available' },
    });
  }

  /** The status swap removes the focused button, as the card body does when its controls change. */
  function swapOutButton() {
    button.remove();
    // happy-dom keeps a removed element as the active one; browsers move focus to the body.
    if (document.activeElement === button) (document.activeElement as HTMLElement | null)?.blur();
  }

  it('moves focus to the card when the focused control disappears with a status change', () => {
    const view = setup();
    act(() => button.focus());
    swapOutButton();
    act(() => vi.runAllTimers());
    view.rerender({ target: card, kind: 'inUse' });
    expect(document.activeElement).toBe(card);
  });

  it('leaves focus alone when it moved to an input elsewhere', () => {
    const view = setup();
    act(() => button.focus());
    act(() => outside.focus());
    view.rerender({ target: card, kind: 'inUse' });
    expect(document.activeElement).toBe(outside);
  });

  it('does not take focus back after a click on empty space, even when it lands on the body later', () => {
    const view = setup();
    act(() => button.focus());
    act(() => button.blur());
    act(() => vi.runAllTimers());
    view.rerender({ target: card, kind: 'inUse' });
    expect(document.activeElement).toBe(document.body);
  });

  it('does nothing without a status change', () => {
    const view = setup();
    act(() => button.focus());
    swapOutButton();
    view.rerender({ target: card, kind: 'available' });
    expect(document.activeElement).not.toBe(card);
  });

  it('works when the card mounts after the first render', () => {
    const view = setup(null);
    view.rerender({ target: card, kind: 'available' });
    act(() => button.focus());
    swapOutButton();
    view.rerender({ target: card, kind: 'inUse' });
    expect(document.activeElement).toBe(card);
  });
});
