import { MOBILE_TAB_PATHS } from '../../app/layout/mobile/mobileTabPaths';

export type TransitionDirection = 'forward' | 'back' | 'fade';

export interface TransitionPlan {
  direction: TransitionDirection;
  /** The resource whose row thumbnail and name morph into the detail header (and back). Desktop only. */
  morphId: number | null;
}

// The tab bar's pages, and `/`, which opens the dashboard.
const TAB_PATHS = new Set(['/', ...MOBILE_TAB_PATHS]);

/** A resource page or one of its tabs (/resources/7, /resources/7/history); group 1 is the resource id. */
export const RESOURCE_PAGE = /^\/resources\/(\d+)(?:\/|$)/;

const isAncestor = (ancestor: string, path: string) => ancestor !== '/' && path.startsWith(`${ancestor}/`);

/**
 * How a navigation between two paths should animate, or null for none (instant).
 * Desktop: only the resource list ⇄ resource page morph. Phone: a crossfade to a top-level tab page (the tab bar),
 * else a directional slide: back for the browser's back (a POP), an app bar back button (`isBack`) or a move up to an
 * ancestor page, forward otherwise. A change of query string alone never animates.
 *
 * A tab page is reached on a phone through the tab bar (or by undoing a tab switch), which is a switch of section,
 * not a step deeper, so it crossfades from any page, except when it is reached as a back navigation.
 */
export function planTransition(
  from: string,
  to: string,
  options: { isDesktop: boolean; isBack: boolean },
): TransitionPlan | null {
  if (from === to) return null;
  // A tab change inside one resource page keeps the page: no slide, like the heading focus that stays put.
  const fromResource = RESOURCE_PAGE.exec(from)?.[1];
  if (fromResource !== undefined && fromResource === RESOURCE_PAGE.exec(to)?.[1]) return null;
  const opening = from === '/resources' ? RESOURCE_PAGE.exec(to) : null;
  const closing = to === '/resources' ? RESOURCE_PAGE.exec(from) : null;
  if (options.isDesktop) {
    if (opening) return { direction: 'forward', morphId: Number(opening[1]) };
    if (closing) return { direction: 'back', morphId: Number(closing[1]) };
    return null;
  }
  if (TAB_PATHS.has(from) && TAB_PATHS.has(to)) return { direction: 'fade', morphId: null };
  if (options.isBack || isAncestor(to, from)) return { direction: 'back', morphId: null };
  if (TAB_PATHS.has(to)) return { direction: 'fade', morphId: null };
  return { direction: 'forward', morphId: null };
}
