import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter } from 'react-router-dom';
import { installViewTransitions } from './installViewTransitions';
import { getMorphId, setMorphId } from './morphStore';

interface FakeTransition {
  finished: Promise<void>;
  ready: Promise<void>;
  updateCallbackDone: Promise<void>;
  skipTransition: ReturnType<typeof vi.fn>;
}

type TestDocument = {
  startViewTransition?: (callback?: () => void) => FakeTransition;
  activeViewTransition?: { skipTransition: () => void } | null;
};
const doc = document as unknown as TestDocument;

let nextTransition: () => FakeTransition;

const fakeTransition = (finished: Promise<void> = new Promise(() => undefined)): FakeTransition => ({
  finished,
  ready: Promise.resolve(),
  updateCallbackDone: Promise.resolve(),
  skipTransition: vi.fn(),
});

function makeRouter(initial = '/resources') {
  const router = createMemoryRouter([{ path: '*', element: null }], { initialEntries: [initial] });
  installViewTransitions(router as never);
  return router;
}

const setDesktop = (desktop: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: desktop && query.includes('min-width'), media: query }));

describe('installViewTransitions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.documentElement.dataset.motion = 'full';
    nextTransition = () => fakeTransition();
    doc.startViewTransition = vi.fn((callback?: () => void) => {
      callback?.();
      return nextTransition();
    });
    setDesktop(true);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete doc.startViewTransition;
    delete doc.activeViewTransition;
    delete document.documentElement.dataset.vt;
    delete document.documentElement.dataset.motion;
    setMorphId(null);
  });

  it('names the row of the opened resource and plans a forward morph on desktop', async () => {
    const router = makeRouter();
    await router.navigate('/resources/4');
    expect(getMorphId()).toBe(4);
    expect(document.documentElement.dataset.vt).toBe('forward');
  });

  it('plans the same morph for the browser back button (a POP), which only the router state subscription sees', async () => {
    const router = makeRouter();
    await router.navigate('/resources/4');
    setMorphId(null);
    delete document.documentElement.dataset.vt;
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe('/resources');
    expect(document.documentElement.dataset.vt).toBe('back');
    expect(getMorphId()).toBe(4);
  });

  it('navigates instantly at motion Off', async () => {
    document.documentElement.dataset.motion = 'off';
    const router = makeRouter();
    await router.navigate('/resources/4');
    expect(getMorphId()).toBeNull();
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it('skips the transition React Router replays on back at motion Off', async () => {
    const router = makeRouter();
    await router.navigate('/resources/4');
    document.documentElement.dataset.motion = 'off';
    const running = { skipTransition: vi.fn() };
    doc.activeViewTransition = running;
    await router.navigate(-1);
    expect(running.skipTransition).toHaveBeenCalled();
    expect(document.documentElement.dataset.vt).toBe('forward'); // still the push's plan, not a new one
    // The replay itself starts later, from <RouterProvider>: it ends at once.
    const replay = doc.startViewTransition?.(() => undefined);
    expect(replay?.skipTransition).toHaveBeenCalled();
  });

  it('does not animate a redirect while the app starts, only replaces after someone navigated', async () => {
    setDesktop(false);
    const router = makeRouter('/');
    await router.navigate('/resources', { replace: true });
    expect(document.documentElement.dataset.vt).toBeUndefined();
    await router.navigate('/resources/4');
    expect(document.documentElement.dataset.vt).toBe('forward');
    delete document.documentElement.dataset.vt;
    await router.navigate('/projects/2', { replace: true });
    expect(document.documentElement.dataset.vt).toBe('forward');
  });

  it('skips a transition nobody planned, such as React Router replaying one on back', () => {
    makeRouter();
    const replay = doc.startViewTransition?.(() => undefined);
    expect(replay?.skipTransition).toHaveBeenCalled();
  });

  it('navigates without a transition where the browser has none', async () => {
    delete doc.startViewTransition;
    const router = makeRouter();
    await router.navigate('/resources/4');
    expect(router.state.location.pathname).toBe('/resources/4');
    expect(getMorphId()).toBeNull();
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it('slides back for the app bar back button, wherever it leads', async () => {
    setDesktop(false);
    const router = makeRouter('/resources/4');
    await router.navigate('/', { state: { vtBack: true } });
    expect(document.documentElement.dataset.vt).toBe('back');
  });

  it('resolves a path relative to the URL, and leaves one relative to the calling route to the router', async () => {
    const router = makeRouter('/resources/4/history');
    await router.navigate('../..', { relative: 'path' });
    expect(router.state.location.pathname).toBe('/resources');
    expect(document.documentElement.dataset.vt).toBe('back');
    expect(getMorphId()).toBe(4);

    delete document.documentElement.dataset.vt;
    await router.navigate('resources/5');
    expect(router.state.location.pathname).toBe('/resources/resources/5');
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it('never animates a change of the query string alone', async () => {
    const router = makeRouter();
    await router.navigate('?sort=name');
    await router.navigate({ search: '?sort=status' });
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it('keeps the plan until the transition has finished, past the fallback timer', async () => {
    let finish = () => undefined as void;
    nextTransition = () => fakeTransition(new Promise<void>((resolve) => (finish = resolve)));
    const router = makeRouter();
    await router.navigate('/resources/4');
    doc.startViewTransition?.(() => undefined);
    await vi.advanceTimersByTimeAsync(2000);
    expect(document.documentElement.dataset.vt).toBe('forward');
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.documentElement.dataset.vt).toBeUndefined();
    expect(getMorphId()).toBeNull();
  });

  it('ends the plan on the fallback timer when no transition starts', async () => {
    const router = makeRouter();
    await router.navigate('/resources/4');
    await vi.advanceTimersByTimeAsync(900);
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it('swallows a rejected transition and still ends the plan', async () => {
    nextTransition = () => ({
      finished: Promise.reject(new Error('aborted')),
      ready: Promise.reject(new DOMException('skipped', 'AbortError')),
      updateCallbackDone: Promise.reject(new Error('update failed')),
      skipTransition: vi.fn(),
    });
    const router = makeRouter();
    await router.navigate('/resources/4');
    expect(() => doc.startViewTransition?.(() => undefined)).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });
});
