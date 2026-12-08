import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useIsOverlayOpen } from './useIsOverlayOpen';

/** Appends `html` in a wrapper `div` and returns its first element. */
const add = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host.firstElementChild as HTMLElement;
};
// MutationObserver callbacks are microtasks.
const flush = () => act(async () => undefined);

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('useIsOverlayOpen', () => {
  it('follows a dialog being added and removed', async () => {
    const { result } = renderHook(() => useIsOverlayOpen());
    expect(result.current).toBe(false);

    const dialog = add('<div role="dialog"></div>');
    await waitFor(() => expect(result.current).toBe(true));

    // Removed from a wrapper that stays in the document.
    dialog.remove();
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('counts a dialog that is already open on mount, and alert dialogs', () => {
    add('<div role="alertdialog"></div>');
    const { result } = renderHook(() => useIsOverlayOpen());
    expect(result.current).toBe(true);
  });

  it.each([
    ['an ancestor', (dialog: HTMLElement) => dialog.parentElement as HTMLElement],
    ['the dialog itself', (dialog: HTMLElement) => dialog],
  ])('follows data-exiting being set on and removed from %s of a dialog that stays', async (_name, target) => {
    const dialog = add('<div role="dialog"></div>');
    const { result } = renderHook(() => useIsOverlayOpen());
    expect(result.current).toBe(true);

    target(dialog).setAttribute('data-exiting', 'true');
    await waitFor(() => expect(result.current).toBe(false));

    target(dialog).removeAttribute('data-exiting');
    await waitFor(() => expect(result.current).toBe(true));
  });

  it.each([
    ['menus and selects', '<div role="dialog" data-trigger="MenuTrigger"></div>'],
    ['popovers that wrap a dialog', '<div data-trigger="DialogTrigger"><section role="dialog"></section></div>'],
    ['a dialog animating out', '<div data-exiting="true"><div role="dialog"></div></div>'],
    ['toasts', '<ol data-sonner-toaster><li role="alertdialog"></li></ol>'],
  ])('ignores %s', async (_name, html) => {
    const { result } = renderHook(() => useIsOverlayOpen());
    add(html);
    await flush();
    expect(result.current).toBe(false);
  });

  it('stops observing on unmount', () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const { unmount } = renderHook(() => useIsOverlayOpen());
    expect(disconnect).not.toHaveBeenCalled();

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
