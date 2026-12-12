export type TransitionDirection = 'forward' | 'back' | 'fade';

export interface TransitionPlan {
  direction: TransitionDirection;
  /** The resource whose row thumbnail and name morph into the detail header (and back). Desktop only. */
  morphId: number | null;
}

const TAB_PATHS = new Set(['/', '/dashboard', '/resources', '/projects', '/messages']);
const DETAIL = /^\/resources\/(\d+)$/;

const isAncestor = (ancestor: string, path: string) => ancestor !== '/' && path.startsWith(`${ancestor}/`);

/**
 * How a navigation between two paths should animate, or null for none (instant).
 * Desktop: only the resource list ⇄ detail morph. Phone: a directional slide for forward and back, a crossfade between
 * the top-level tabs. A change of query string alone never animates.
 */
export function planTransition(
  from: string,
  to: string,
  options: { isDesktop: boolean; isPop: boolean },
): TransitionPlan | null {
  if (from === to) return null;
  const opening = from === '/resources' ? DETAIL.exec(to) : null;
  const closing = to === '/resources' ? DETAIL.exec(from) : null;
  if (options.isDesktop) {
    if (opening) return { direction: 'forward', morphId: Number(opening[1]) };
    if (closing) return { direction: 'back', morphId: Number(closing[1]) };
    return null;
  }
  if (TAB_PATHS.has(from) && TAB_PATHS.has(to)) return { direction: 'fade', morphId: null };
  if (isAncestor(to, from)) return { direction: 'back', morphId: null };
  return { direction: options.isPop ? 'back' : 'forward', morphId: null };
}
