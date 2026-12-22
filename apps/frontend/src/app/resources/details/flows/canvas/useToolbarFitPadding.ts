import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getViewportForBounds, useReactFlow, type FitViewOptions } from '@xyflow/react';

// ponytail: fixed floor, derive it from the graph bounding box if 0.02 ever bites.
// React Flow's default minZoom of 0.5 clamps fitView on flows taller than the pane,
// which then centres on the bounding box and parks the viewport in a gap between
// nodes - the canvas looks empty even though every node is rendered.
export const FLOW_MIN_ZOOM = 0.02;

/** Room between the toolbar and the topmost card, which its input handles stick into. */
const GAP = 12;

/** React Flow's default padding, with the toolbar's room at the top. */
const paddingBelow = (top: number): FitViewOptions['padding'] =>
  top ? { top: `${top}px`, right: 0.1, bottom: 0.1, left: 0.1 } : 0.1;

/**
 * Fit view options that keep cards clear of the toolbar, which wraps to as many rows as the canvas needs: put
 * `toolbarRef` on the toolbar and pass `fitViewOptions` to everything that fits the view. A view nobody moved since it
 * was fitted is fitted again when the toolbar's height or the canvas size changes, e.g. once a button that loads late
 * appears, or when edit mode or the MQTT explorer makes the canvas narrower.
 */
export function useToolbarFitPadding() {
  // The room at the top, and the canvas size the view was fitted to.
  const [{ top, width, height }, setSize] = useState({ top: 0, width: 0, height: 0 });
  const { fitView, getViewport, getNodes, getNodesBounds } = useReactFlow();
  const toolbar = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  const toolbarRef = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    toolbar.current = element;
    if (!element) return;
    const pane = element.offsetParent;
    const measure = () => {
      const next = {
        top: element.offsetHeight ? element.offsetTop + element.offsetHeight + GAP : 0,
        width: pane?.clientWidth ?? 0,
        height: pane?.clientHeight ?? 0,
      };
      setSize((size) =>
        size.top === next.top && size.width === next.width && size.height === next.height ? size : next,
      );
    };
    // Measured while the canvas mounts, so the first fit already knows it.
    measure();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(element);
    if (pane) observer.current.observe(pane);
  }, []);

  const fittedSize = useRef({ top: 0, width: 0, height: 0 });
  useEffect(() => {
    const before = fittedSize.current;
    fittedSize.current = { top, width, height };
    if (!before.top || !top || getNodes().length === 0) return;
    const fitted = getViewportForBounds(
      getNodesBounds(getNodes()),
      before.width,
      before.height,
      FLOW_MIN_ZOOM,
      2,
      paddingBelow(before.top),
    );
    const current = getViewport();
    const untouched =
      Math.abs(fitted.x - current.x) < 1 &&
      Math.abs(fitted.y - current.y) < 1 &&
      Math.abs(fitted.zoom - current.zoom) < 0.001;
    if (untouched) void fitView({ padding: paddingBelow(top) });
  }, [top, width, height, fitView, getViewport, getNodes, getNodesBounds]);

  const fitViewOptions = useMemo<FitViewOptions>(() => ({ padding: paddingBelow(top) }), [top]);
  return { toolbarRef, fitViewOptions };
}
