import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from './toastProvider';
import { useIsOverlayOpen } from './useIsOverlayOpen';

interface ToasterProps {
  position: string;
  className?: string;
  swipeDirections: string[];
  offset: object;
  mobileOffset: object;
}
const toaster = vi.hoisted(() => vi.fn((_props: ToasterProps) => null));
vi.mock('sonner', () => ({ toast: {}, Toaster: toaster }));
vi.mock('@attraccess/ui', () => ({ useAppTheme: () => ({ resolvedTheme: 'light' }) }));

const add = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
};
// MutationObserver callbacks are microtasks.
const flush = () => act(async () => undefined);

afterEach(() => {
  document.body.innerHTML = '';
});

describe('useIsOverlayOpen', () => {
  it('follows a dialog being added and removed', async () => {
    const { result } = renderHook(() => useIsOverlayOpen());
    expect(result.current).toBe(false);

    const dialog = add('<div role="dialog"></div>');
    await waitFor(() => expect(result.current).toBe(true));

    dialog.remove();
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('counts a dialog that is already open on mount, and alert dialogs', () => {
    add('<div role="alertdialog"></div>');
    const { result } = renderHook(() => useIsOverlayOpen());
    expect(result.current).toBe(true);
  });

  it('follows data-exiting being set on and removed from a dialog that stays', async () => {
    const dialog = add('<div role="dialog"></div>');
    const { result } = renderHook(() => useIsOverlayOpen());

    dialog.setAttribute('data-exiting', 'true');
    await waitFor(() => expect(result.current).toBe(false));

    dialog.removeAttribute('data-exiting');
    await waitFor(() => expect(result.current).toBe(true));
  });

  it.each([
    ['popovers, menus and selects', '<div role="dialog" data-trigger="MenuTrigger"></div>'],
    ['a dialog animating out', '<div data-exiting="true"><div role="dialog"></div></div>'],
    ['toasts', '<ol data-sonner-toaster><li role="alertdialog"></li></ol>'],
  ])('ignores %s', async (_name, html) => {
    const { result } = renderHook(() => useIsOverlayOpen());
    add(html);
    await flush();
    expect(result.current).toBe(false);
  });
});

describe('ToastProvider', () => {
  const lastProps = () => toaster.mock.calls[toaster.mock.calls.length - 1][0];

  it('moves the toaster to the top while a dialog is open, without ever changing its position', async () => {
    render(<ToastProvider>content</ToastProvider>);
    expect(lastProps()).toMatchObject({ className: undefined, swipeDirections: ['bottom', 'right'] });

    const dialog = add('<div role="dialog"></div>');
    await waitFor(() => expect(lastProps()).toMatchObject({ className: 'toaster-top', swipeDirections: ['top'] }));

    dialog.remove();
    await waitFor(() => expect(lastProps().className).toBeUndefined());
    expect(new Set(toaster.mock.calls.map(([props]) => props.position))).toEqual(new Set(['bottom-right']));
  });

  it('keeps the top offset clear of the safe area', () => {
    render(<ToastProvider>content</ToastProvider>);
    expect(lastProps().offset).toMatchObject({ top: 'calc(24px + env(safe-area-inset-top, 0px))' });
    expect(lastProps().mobileOffset).toMatchObject({ top: 'calc(16px + env(safe-area-inset-top, 0px))' });
  });
});
