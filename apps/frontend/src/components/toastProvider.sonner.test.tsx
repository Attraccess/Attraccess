import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from './toastProvider';

// Vitest does not process CSS, so `?raw` imports come back empty.
const stylesheet = readFileSync(join(__dirname, 'toastProvider.css'), 'utf8');

vi.mock('@attraccess/ui', () => ({ useAppTheme: () => ({ resolvedTheme: 'light' }) }));

afterEach(() => {
  act(() => void toast.dismiss());
});

// toastProvider.css moves the list with sonner's own attributes and variables. A sonner upgrade that renames one of
// them would silently put toasts back over the drawer buttons.
describe('sonner internals toastProvider.css relies on', () => {
  it('renders the attributes, variables and class the stylesheet selects', async () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    render(<ToastProvider>content</ToastProvider>);
    act(() => void toast('hello'));

    const item = await waitFor(() => {
      const element = document.querySelector('[data-sonner-toast][data-y-position="bottom"][data-mounted="true"]');
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });
    const list = item.parentElement as HTMLElement;
    expect(list.matches('[data-sonner-toaster][data-y-position="bottom"].toaster-top')).toBe(true);
    for (const name of ['--offset-top', '--mobile-offset-top', '--mobile-offset-left', '--mobile-offset-right']) {
      expect(list.style.getPropertyValue(name), name).not.toBe('');
    }
    expect(list.style.getPropertyValue('--gap')).not.toBe('');

    const sonnerCss = [...document.querySelectorAll('style')].map((style) => style.textContent).join('');
    for (const name of [
      '[data-sonner-toast][data-y-position=bottom]{bottom:0;--y:translateY(100%);--lift:-1;--lift-amount:calc(var(--lift) * var(--gap))}',
      '[data-mounted=true]',
    ]) {
      expect(sonnerCss).toContain(name);
    }
    // The stylesheet selects what this test checks above.
    // Sonner sets `--lift-amount` in exactly three rules; a new one could override ours for bottom toasts.
    expect(sonnerCss.match(/--lift-amount:/g)).toHaveLength(3);
    for (const name of [
      '.toaster-top',
      '--lift:',
      '--offset-top',
      '--mobile-offset-top',
      '--mobile-offset-left',
      '--mobile-offset-right',
    ]) {
      expect(stylesheet).toContain(name);
    }

    dialog.remove();
    await waitFor(() => expect(document.querySelector('[data-sonner-toaster]')).not.toHaveClass('toaster-top'));
    // Same nodes: the list moved, sonner did not rebuild it.
    expect(document.querySelector('[data-sonner-toast]')).toBe(item);
  });
});
