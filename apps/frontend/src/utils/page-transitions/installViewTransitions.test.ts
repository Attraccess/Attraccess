import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter } from 'react-router-dom';
import { installViewTransitions } from './installViewTransitions';
import { getMorphId, setMorphId } from './morphStore';

function makeRouter() {
  const router = createMemoryRouter([{ path: '*', element: null }], { initialEntries: ['/resources'] });
  installViewTransitions(router as never);
  return router;
}

describe('installViewTransitions', () => {
  beforeEach(() => {
    document.documentElement.dataset.motion = 'full';
    (document as unknown as { startViewTransition: () => void }).startViewTransition = vi.fn();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width'), media: query }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (document as unknown as { startViewTransition?: () => void }).startViewTransition;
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
});
