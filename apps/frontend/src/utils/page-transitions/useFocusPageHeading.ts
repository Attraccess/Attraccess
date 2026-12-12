import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const RESOURCE_PAGE = /^\/resources\/(\d+)(?:\/|$)/;
const POLL_MS = 100;
const POLL_LIMIT = 15;
const TRANSITION_FALLBACK_MS = 420;

/** Moving between the tabs of one resource page keeps the page, so focus stays where it is. */
export function isSamePage(from: string, to: string): boolean {
  const a = RESOURCE_PAGE.exec(from);
  const b = RESOURCE_PAGE.exec(to);
  return from === to || (!!a && !!b && a[1] === b[1]);
}

function findHeading(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('main h1') ??
    document.querySelector<HTMLElement>('[data-page-title]') ??
    document.querySelector<HTMLElement>('h1')
  );
}

const hasOpenOverlay = () => !!document.querySelector('[role="dialog"], [role="alertdialog"]');

/**
 * Moves focus to the new page's main heading (tabIndex -1, no focus ring) unless the user has already moved on or an
 * overlay is open. Resolves after a running page transition, so focus does not jump under the animation.
 */
export async function focusPageHeading(startedFrom: Element | null, isCancelled: () => boolean) {
  const transition = (document as Document & { activeViewTransition?: { finished: Promise<unknown> } })
    .activeViewTransition;
  if (transition) await transition.finished.catch(() => undefined);
  else if (document.documentElement.dataset.vt) await new Promise((r) => setTimeout(r, TRANSITION_FALLBACK_MS));

  for (let attempt = 0; attempt < POLL_LIMIT && !isCancelled(); attempt++) {
    const heading = findHeading();
    if (heading) {
      const active = document.activeElement;
      const userMovedOn = active && active !== document.body && active !== startedFrom;
      if (userMovedOn || hasOpenOverlay()) return;
      heading.tabIndex = -1;
      heading.classList.add('outline-none');
      heading.focus({ preventScroll: true });
      return;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

/**
 * After every route change, focus the new page's main heading: keyboard and screen reader users land at the top of
 * the new page. Not on the first page load, not for a change of the query string alone (table sort, search, page) and
 * not for the tabs inside one resource page.
 */
export function useFocusPageHeading() {
  const { pathname } = useLocation();
  const previous = useRef<string | null>(null);

  useEffect(() => {
    const before = previous.current;
    previous.current = pathname;
    if (before === null || isSamePage(before, pathname)) return;
    let cancelled = false;
    void focusPageHeading(document.activeElement, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [pathname]);
}
