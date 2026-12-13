import { flushSync } from 'react-dom';
import { parsePath, resolvePath, type createBrowserRouter, type To } from 'react-router-dom';
import { setMorphId } from './morphStore';
import { planTransition, type TransitionPlan } from './transitionPlan';

type AppRouter = ReturnType<typeof createBrowserRouter>;

// Only a navigation that never starts a transition ends on this timer; a started one ends when it finishes.
const SETTLE_FALLBACK_MS = 900;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
// Counts planned transitions, so a finishing one does not clear the plan of a newer one.
let generation = 0;

const motionAllowsTransitions = () => {
  const level = document.documentElement.dataset.motion;
  return (level === 'full' || level === 'calm') && typeof document.startViewTransition === 'function';
};

const isDesktop = () => window.matchMedia('(min-width: 48rem)').matches;

/** The navigation state of an app bar back button (PageHeader `backTo`): it slides back like the browser's back. */
const isBackButtonState = (state: unknown) =>
  typeof state === 'object' && state !== null && (state as { vtBack?: unknown }).vtBack === true;

const ignoreRejection = (promise: Promise<unknown> | undefined) => {
  promise?.catch(() => undefined);
};

/**
 * The path a navigation leads to, or null when only the router knows. Nested <Routes> hand the router resolved paths,
 * and a path relative to the URL (`relative: 'path'`) resolves here; one relative to the calling route (the default)
 * depends on the route that called, so it navigates without a transition.
 */
function targetPath(to: To, from: string, relative: string | undefined): string | null {
  const pathname = typeof to === 'string' ? parsePath(to).pathname : to.pathname;
  if (pathname && !pathname.startsWith('/') && relative !== 'path') return null;
  return resolvePath(to, from).pathname;
}

function begin(plan: TransitionPlan) {
  clearTimeout(settleTimer);
  generation++;
  document.documentElement.dataset.vt = plan.direction;
  // The old page must already carry the name when the browser takes its snapshot.
  if (plan.morphId !== null) flushSync(() => setMorphId(plan.morphId));
  settleTimer = setTimeout(end, SETTLE_FALLBACK_MS);
}

function end() {
  clearTimeout(settleTimer);
  delete document.documentElement.dataset.vt;
  setMorphId(null);
}

/**
 * Every view transition in the document passes here, React Router's included: it starts them itself, later, from
 * its <RouterProvider>. A transition never blocks or breaks navigation (its rejections are caught), one that the
 * motion level does not allow ends at once (React Router replays a transition on back whatever the level), and a
 * planned one keeps its direction and names until it has finished.
 */
function guardStartViewTransition() {
  const start = document.startViewTransition;
  if (typeof start !== 'function') return;
  document.startViewTransition = function (this: Document, ...args: Parameters<Document['startViewTransition']>) {
    const transition = start.apply(this, args);
    if (!transition) return transition;
    ignoreRejection(transition.ready);
    ignoreRejection(transition.updateCallbackDone);
    ignoreRejection(transition.finished);
    // Not allowed at this level, or not planned here: React Router replays a transition on back for any path it once
    // animated (a tab change inside one resource page, say), which would crossfade where nothing should move.
    if (!motionAllowsTransitions() || !document.documentElement.dataset.vt) {
      transition.skipTransition();
      return transition;
    }
    const owner = generation;
    clearTimeout(settleTimer);
    transition.finished
      .catch(() => undefined)
      .finally(() => {
        if (owner === generation) end();
      });
    return transition;
  } as Document['startViewTransition'];
}

/**
 * Page transitions for the data router (ATT-1573). React Router runs a navigation that asks for `viewTransition` inside
 * `document.startViewTransition`, and so the nested <Routes> update too (they re-render from the same router state);
 * the browser's back and forward replay the transition of the push they undo. This makes every push and replace ask for
 * one when the motion level allows it (Calm, Full) and the browser supports it, sets the direction on <html data-vt> and
 * names the morphing thumbnail and title. Anything else navigates instantly.
 */
export function installViewTransitions(router: AppRouter) {
  guardStartViewTransition();
  const navigate = router.navigate.bind(router);
  // A redirect while the app starts (`/` → `/resources`) replaces the URL before anyone navigated: still the first load.
  let userNavigated = false;
  router.navigate = ((to: Parameters<AppRouter['navigate']>[0], options?: Parameters<AppRouter['navigate']>[1]) => {
    const isStartupRedirect = options?.replace === true && !userNavigated;
    if (!options?.replace) userNavigated = true;
    if (
      typeof to === 'number' ||
      to == null ||
      isStartupRedirect ||
      options?.viewTransition !== undefined ||
      !motionAllowsTransitions()
    ) {
      return navigate(to as never, options);
    }
    const from = router.state.location.pathname;
    const target = targetPath(to, from, options?.relative);
    const plan =
      target === null
        ? null
        : planTransition(from, target, { isDesktop: isDesktop(), isBack: isBackButtonState(options?.state) });
    if (!plan) return navigate(to, options);
    begin(plan);
    return navigate(to, { ...options, viewTransition: true });
  }) as AppRouter['navigate'];

  // Back and forward: the router updates its state in its own popstate listener, which runs before any listener added
  // later, so by then the browser location and router.state agree. Subscribers run in registration order, and this one
  // is registered before React's (RouterProvider), so the plan is ready before the browser takes its snapshot.
  let currentPath = router.state.location.pathname;
  router.subscribe((state) => {
    const previousPath = currentPath;
    currentPath = state.location.pathname;
    if (state.historyAction !== 'POP') return;
    if (previousPath !== currentPath) userNavigated = true;
    if (!motionAllowsTransitions()) {
      // React Router starts its replay later (guardStartViewTransition skips it); this ends one still running.
      (document as Document & { activeViewTransition?: ViewTransition | null }).activeViewTransition?.skipTransition();
      return;
    }
    const plan = planTransition(previousPath, currentPath, { isDesktop: isDesktop(), isBack: true });
    if (plan) begin(plan);
  });
}
