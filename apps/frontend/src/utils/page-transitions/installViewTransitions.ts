import { flushSync } from 'react-dom';
import type { createBrowserRouter } from 'react-router-dom';
import { setMorphId } from './morphStore';
import { planTransition, type TransitionPlan } from './transitionPlan';

type AppRouter = ReturnType<typeof createBrowserRouter>;

const SETTLE_MS = 900;
let settleTimer: ReturnType<typeof setTimeout> | undefined;

const motionAllowsTransitions = () => {
  const level = document.documentElement.dataset.motion;
  return (level === 'full' || level === 'calm') && typeof document.startViewTransition === 'function';
};

const isDesktop = () => window.matchMedia('(min-width: 48rem)').matches;

function begin(plan: TransitionPlan) {
  clearTimeout(settleTimer);
  document.documentElement.dataset.vt = plan.direction;
  // The old page must already carry the name when the browser takes its snapshot.
  if (plan.morphId !== null) flushSync(() => setMorphId(plan.morphId));
  settleTimer = setTimeout(end, SETTLE_MS);
}

function end() {
  clearTimeout(settleTimer);
  delete document.documentElement.dataset.vt;
  setMorphId(null);
}

/**
 * Page transitions for the data router (ATT-1573). React Router runs a navigation that asks for `viewTransition` inside
 * `document.startViewTransition`, and so the nested <Routes> update too (they re-render from the same router state);
 * the browser's back and forward replay the transition of the push they undo. This makes every push and replace ask for
 * one when the motion level allows it (Calm, Full) and the browser supports it, sets the direction on <html data-vt> and
 * names the morphing thumbnail and title. Anything else navigates instantly.
 */
export function installViewTransitions(router: AppRouter) {
  const navigate = router.navigate.bind(router);
  router.navigate = ((to: Parameters<AppRouter['navigate']>[0], options?: Parameters<AppRouter['navigate']>[1]) => {
    if (typeof to === 'number' || options?.viewTransition !== undefined || !motionAllowsTransitions()) {
      return navigate(to as never, options);
    }
    const target = new URL(typeof to === 'string' ? to : (to?.pathname ?? ''), window.location.href);
    const plan = planTransition(router.state.location.pathname, target.pathname, {
      isDesktop: isDesktop(),
      isPop: false,
    });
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
    if (state.historyAction !== 'POP' || !motionAllowsTransitions()) return;
    const plan = planTransition(previousPath, currentPath, { isDesktop: isDesktop(), isPop: true });
    if (plan) begin(plan);
  });
}
