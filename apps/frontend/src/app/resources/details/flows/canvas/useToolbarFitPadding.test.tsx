import { render } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getViewportForBounds, type Viewport } from '@xyflow/react';
import { useToolbarFitPadding } from './useToolbarFitPadding';

const flow = vi.hoisted(() => ({
  fitView: vi.fn(),
  bounds: { x: 0, y: 0, width: 1000, height: 500 },
  store: { width: 800, height: 600, minZoom: 0.02, maxZoom: 2, nodeLookup: new Map([['a', {}]]) },
}));
vi.mock('@xyflow/react', async (importOriginal) => {
  const reactFlow = { fitView: flow.fitView, getNodesBounds: () => flow.bounds };
  const store = { getState: () => flow.store };
  const stores = { viewportStore: store, nodesStore: store, optionsStore: store };
  return {
    getViewportForBounds: (await importOriginal<typeof import('@xyflow/react')>()).getViewportForBounds,
    useReactFlow: () => reactFlow,
    useReactFlowStoreApi: () => stores,
    useViewportStore: (select: (state: typeof flow.store) => unknown) => select(flow.store),
  };
});

let toolbarHeight = 0;
let resizeToolbar: () => void;
const observe = vi.fn();
const disconnect = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  flow.bounds = { x: 0, y: 0, width: 1000, height: 500 };
  flow.store.width = 800;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => toolbarHeight);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(15);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resizeToolbar = callback;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

let hook: ReturnType<typeof useToolbarFitPadding>;
function Toolbar() {
  hook = useToolbarFitPadding();
  return <div ref={hook.toolbarRef} data-testid="toolbar" />;
}
const side = '4.545%';
const padding = (top: number) => ({ top: `${top}px`, right: side, bottom: side, left: side }) as const;
/** The view React Flow ends on when it fits the whole flow with this much room at the top. */
const fitted = (top: number): Viewport =>
  getViewportForBounds(flow.bounds, flow.store.width, flow.store.height, 0.02, 2, padding(top));

it('keeps the default padding while the toolbar has no size', () => {
  toolbarHeight = 0;
  render(<Toolbar />);
  expect(hook.fitViewOptions).toEqual({ padding: side });
});

it('reserves the toolbar and a gap at the top, following its height', () => {
  toolbarHeight = 40;
  const { getByTestId, unmount } = render(<Toolbar />);
  expect(hook.fitViewOptions).toEqual({ padding: padding(67) });
  expect(observe).toHaveBeenCalledWith(getByTestId('toolbar'));
  toolbarHeight = 90;
  act(() => resizeToolbar());
  expect(hook.fitViewOptions).toEqual({ padding: padding(117) });
  // Nothing was fitted yet, so nothing is fitted again.
  expect(flow.fitView).not.toHaveBeenCalled();
  unmount();
  expect(disconnect).toHaveBeenCalled();
});

it('fits a fitted view again when the toolbar grows, also when cards grew with it', () => {
  toolbarHeight = 40;
  render(<Toolbar />);
  hook.onMove(null, fitted(67));
  flow.bounds = { ...flow.bounds, height: 700 };
  toolbarHeight = 90;
  act(() => resizeToolbar());
  expect(flow.fitView).toHaveBeenLastCalledWith({ padding: padding(117) });
});

it('fits a fitted view again when only the canvas width changes, also while the last fit is still queued', () => {
  toolbarHeight = 40;
  const { rerender } = render(<Toolbar />);
  hook.onMove(null, fitted(67));
  for (const width of [700, 600, 500]) {
    flow.store.width = width;
    rerender(<Toolbar />);
  }
  expect(flow.fitView).toHaveBeenCalledTimes(3);
  // A queued fit lands on the canvas size of its frame, not on the size it was asked for.
  flow.store.width = 450;
  hook.onMove(null, fitted(67));
  rerender(<Toolbar />);
  expect(flow.fitView).toHaveBeenCalledTimes(4);
});

it.each([
  ['a person moved', (view: Viewport) => hook.onMove(new MouseEvent('mousemove'), view)],
  ['a zoom button or a link to one node moved', (view: Viewport) => hook.onMove(null, { ...view, zoom: 1 })],
])('leaves a view %s where it is', (_, move) => {
  toolbarHeight = 40;
  const { rerender } = render(<Toolbar />);
  hook.onMove(null, fitted(67));
  move(fitted(67));
  flow.store.width = 500;
  rerender(<Toolbar />);
  expect(flow.fitView).not.toHaveBeenCalled();
});
