import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { isOverlayOpen } from '../../components/isOverlayOpen';
import { RESOURCE_PAGE } from './transitionPlan';

const POLL_MS = 100;
const POLL_LIMIT = 15;
// How long an open overlay (one still closing without `data-exiting`, say) is waited for before focus is left alone.
const OVERLAY_WAITS = 5;
const TRANSITION_FALLBACK_MS = 420;
// How long a heading that gets replaced while the page loads is followed.
const FOLLOW_LIMIT = 30;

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

function focusHeading(heading: HTMLElement) {
  heading.tabIndex = -1;
  // An attribute, not a class: React rewrites className when the heading re-renders and would drop the class.
  heading.setAttribute('data-page-heading-focus', '');
  heading.focus({ preventScroll: true });
}

/**
 * A page that loads in stages replaces its heading (the cached header, then the real one). When the heading we focused
 * is swapped out and nothing else has taken focus, the new heading gets it instead of the page body.
 */
async function keepFocusOnHeading(focused: HTMLElement, isCancelled: () => boolean) {
  let heading = focused;
  for (let attempt = 0; attempt < FOLLOW_LIMIT && !isCancelled(); attempt++) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    if (heading.isConnected) continue;
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = findHeading();
    if (next) {
      heading = next;
      focusHeading(next);
    }
  }
}

/**
 * Moves focus to the new page's main heading (tabIndex -1, no focus ring) unless the user has already moved on or an
 * overlay (drawer, modal) is still open after a short wait; popovers, toasts and dialogs animating out do
 * not count. Resolves after a running page transition, so focus does not jump under the animation.
 */
export async function focusPageHeading(startedFrom: Element | null, isCancelled: () => boolean) {
  const transition = (document as Document & { activeViewTransition?: { finished: Promise<unknown> } })
    .activeViewTransition;
  if (transition) await transition.finished.catch(() => undefined);
  else if (document.documentElement.dataset.vt) await new Promise((r) => setTimeout(r, TRANSITION_FALLBACK_MS));

  let overlayWaits = 0;
  for (let attempt = 0; attempt < POLL_LIMIT && !isCancelled(); attempt++) {
    const heading = findHeading();
    if (heading && !isOverlayOpen()) {
      const active = document.activeElement;
      const userMovedOn = active && active !== document.body && active !== startedFrom;
      if (userMovedOn) return;
      focusHeading(heading);
      await keepFocusOnHeading(heading, isCancelled);
      return;
    }
    // An overlay that is still on its way out gets a moment; one that stays open keeps the focus.
    if (heading && ++overlayWaits > OVERLAY_WAITS) return;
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
  const navigationType = useNavigationType();
  const previous = useRef<string | null>(null);
  const userNavigated = useRef(false);

  useEffect(() => {
    const before = previous.current;
    previous.current = pathname;
    if (before === null || isSamePage(before, pathname)) return;
    // A redirect before anyone navigated (`/` → `/resources`) is still the first load.
    if (navigationType === 'REPLACE' && !userNavigated.current) return;
    userNavigated.current = true;
    let cancelled = false;
    void focusPageHeading(document.activeElement, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [pathname, navigationType]);
}
