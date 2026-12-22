import { render } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useToolbarFitPadding } from './useToolbarFitPadding';

const flow = vi.hoisted(() => ({
  fitView: vi.fn(),
  getViewport: vi.fn(),
  getNodes: vi.fn(() => [{ id: 'a' }]),
  getNodesBounds: vi.fn(),
  viewportFor: vi.fn(),
}));
vi.mock('@xyflow/react', () => ({ useReactFlow: () => flow, getViewportForBounds: flow.viewportFor }));

let height = 0;
let width = 800;
let resize: () => void;
const originalObserver = global.ResizeObserver;
beforeEach(() => {
  flow.fitView.mockClear();
  flow.viewportFor.mockReturnValue({ x: 1, y: 2, zoom: 0.5 });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height);
  width = 800;
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(15);
  // jsdom has no offsetParent at all, and no canvas size to spy on.
  const stubs = {
    offsetParent: (el: HTMLElement) => el.parentElement,
    clientWidth: () => width,
    clientHeight: () => 600,
  };
  for (const [name, stub] of Object.entries(stubs)) {
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) {
        return stub(this);
      },
    });
  }
  global.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      resize = () => callback([], this);
    }
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const name of ['offsetParent', 'clientWidth', 'clientHeight'])
    Reflect.deleteProperty(HTMLElement.prototype, name);
  global.ResizeObserver = originalObserver;
});

let options: ReturnType<typeof useToolbarFitPadding>['fitViewOptions'];
function Toolbar() {
  const { toolbarRef, fitViewOptions } = useToolbarFitPadding();
  options = fitViewOptions;
  return <div ref={toolbarRef} />;
}
const padding = (top: number) => ({ top: `${top}px`, right: 0.1, bottom: 0.1, left: 0.1 });

it('keeps the default padding while the toolbar has no size', () => {
  height = 0;
  render(<Toolbar />);
  expect(options).toEqual({ padding: 0.1 });
});

it('reserves the toolbar and a gap at the top, following its height', () => {
  height = 40;
  render(<Toolbar />);
  expect(options).toEqual({ padding: padding(67) });
  height = 90;
  flow.getViewport.mockReturnValue({ x: 300, y: 2, zoom: 0.5 });
  act(() => resize());
  expect(options).toEqual({ padding: padding(117) });
  // The user has moved the view: it stays where it is.
  expect(flow.fitView).not.toHaveBeenCalled();
});

it('fits an untouched view again when the toolbar grows', () => {
  height = 40;
  render(<Toolbar />);
  height = 90;
  width = 500;
  flow.getViewport.mockReturnValue({ x: 1, y: 2, zoom: 0.5 });
  act(() => resize());
  expect(flow.fitView).toHaveBeenCalledWith({ padding: padding(117) });
  // The view was fitted to the canvas as it was then, before edit mode made it narrower.
  expect(flow.viewportFor).toHaveBeenCalledWith(undefined, 800, 600, 0.02, 2, padding(67));
});

it('fits an untouched view again when only the canvas width changes', () => {
  height = 40;
  render(<Toolbar />);
  width = 500;
  flow.getViewport.mockReturnValue({ x: 1, y: 2, zoom: 0.5 });
  act(() => resize());
  expect(flow.fitView).toHaveBeenCalledWith({ padding: padding(67) });
  expect(flow.viewportFor).toHaveBeenCalledWith(undefined, 800, 600, 0.02, 2, padding(67));
});
