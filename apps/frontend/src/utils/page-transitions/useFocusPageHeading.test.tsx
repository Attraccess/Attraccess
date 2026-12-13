import { act, render } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSamePage, useFocusPageHeading } from './useFocusPageHeading';

let go: (to: string, options?: { replace?: boolean }) => void;

function Page() {
  useFocusPageHeading();
  go = useNavigate();
  return (
    <main>
      <h1>Title</h1>
      <button>other</button>
    </main>
  );
}

const heading = () => document.querySelector('h1') as HTMLElement;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function navigateTo(to: string, options?: { replace?: boolean }) {
  await act(async () => {
    go(to, options);
    await vi.advanceTimersByTimeAsync(300);
  });
}

describe('useFocusPageHeading', () => {
  it('leaves focus alone on the first page load', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Page />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(document.activeElement).toBe(document.body);
  });

  it('treats a redirect while the app starts as the first load, but not a replace after a navigation', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Page />
      </MemoryRouter>,
    );
    await navigateTo('/resources', { replace: true });
    expect(document.activeElement).toBe(document.body);

    await navigateTo('/projects');
    (document.activeElement as HTMLElement).blur();
    await navigateTo('/dashboard', { replace: true });
    expect(document.activeElement).toBe(heading());
  });

  it('focuses the main heading after a route change, without a ring', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Page />
      </MemoryRouter>,
    );
    await navigateTo('/resources');
    expect(document.activeElement).toBe(heading());
    expect(heading()).toHaveAttribute('tabindex', '-1');
    expect(heading().hasAttribute('data-page-heading-focus')).toBe(true);
  });

  it('ignores query-string changes and the tabs of one resource page', async () => {
    render(
      <MemoryRouter initialEntries={['/resources/4']}>
        <Page />
      </MemoryRouter>,
    );
    await navigateTo('/resources/4?sort=name');
    await navigateTo('/resources/4/history');
    expect(document.activeElement).toBe(document.body);
  });

  it('does not steal focus the user already moved elsewhere', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Page />
      </MemoryRouter>,
    );
    // A running page transition delays the focus; the user tabs somewhere else meanwhile.
    document.documentElement.dataset.vt = 'forward';
    await act(async () => {
      go('/resources');
      await vi.advanceTimersByTimeAsync(10);
    });
    document.querySelector('button')?.focus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    delete document.documentElement.dataset.vt;
    expect(document.activeElement?.tagName).toBe('BUTTON');
  });

  it('moves focus to the replacement when the focused heading is swapped out while the page loads', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Page />
      </MemoryRouter>,
    );
    await navigateTo('/resources/4');
    const first = heading();
    expect(document.activeElement).toBe(first);
    // The cached header gives way to the real one: a different element, and the old one takes focus with it.
    first.replaceWith(Object.assign(document.createElement('h1'), { textContent: 'Real title' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(document.activeElement).toBe(heading());
    expect(heading().textContent).toBe('Real title');
  });

  describe('with a dialog in the document', () => {
    let dialog: HTMLElement;
    afterEach(() => dialog.remove());

    function addDialog(exiting: boolean) {
      dialog = document.createElement('div');
      if (exiting) dialog.setAttribute('data-exiting', 'true');
      dialog.innerHTML = '<div role="dialog"></div>';
      document.body.append(dialog);
    }

    it('focuses the heading past a dialog that is animating out', async () => {
      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Page />
        </MemoryRouter>,
      );
      addDialog(true);
      await navigateTo('/resources');
      expect(document.activeElement).toBe(heading());
    });

    it('waits for a dialog that closes shortly after the route change', async () => {
      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Page />
        </MemoryRouter>,
      );
      addDialog(false);
      await act(async () => {
        go('/resources');
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(document.activeElement).toBe(document.body);
      dialog.remove();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(document.activeElement).toBe(heading());
    });

    it('leaves focus alone while a dialog stays open', async () => {
      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Page />
        </MemoryRouter>,
      );
      addDialog(false);
      await navigateTo('/resources');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(document.activeElement).toBe(document.body);
    });
  });

  it('knows which paths are the same page', () => {
    expect(isSamePage('/resources/4', '/resources/4/people')).toBe(true);
    expect(isSamePage('/resources/4', '/resources/5')).toBe(false);
  });
});
