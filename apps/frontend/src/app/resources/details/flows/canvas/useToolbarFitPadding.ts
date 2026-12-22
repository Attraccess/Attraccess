import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getViewportForBounds,
  useReactFlow,
  useStore,
  useStoreApi,
  type FitViewOptions,
  type OnMove,
} from '@xyflow/react';

/** Room between the toolbar and the topmost card: the card's input handles stick out into it. */
const GAP = 12;

/** React Flow's default padding, with the toolbar's room at the top. */
const paddingBelow = (top: number): FitViewOptions['padding'] =>
  top ? { top: `${top}px`, right: 0.1, bottom: 0.1, left: 0.1 } : 0.1;

/**
 * Fit view options that keep cards clear of the toolbar, which wraps to as many rows as the canvas needs: put
 * `toolbarRef` on the toolbar, `onMove` on the canvas, and pass `fitViewOptions` to everything that fits the view. A
 * view nobody moved since the whole flow was fitted is fitted again when the toolbar's height or the canvas size
 * changes, e.g. once a button that loads late appears, or when edit mode or the MQTT explorer makes the canvas narrower.
 */
export function useToolbarFitPadding() {
  const [top, setTop] = useState(0);
  const { fitView, getNodesBounds } = useReactFlow();
  const store = useStoreApi();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);

  const toolbarRef = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const measure = () => setTop(element.offsetHeight ? element.offsetTop + element.offsetHeight + GAP : 0);
    // Measured while the canvas mounts, so the first fit already knows it.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Whether the view shows the whole flow as a fit would. Decided when the view changes, not when the size does: by then
  // the cards can have grown (edit mode adds notices), and a fit that is still queued lands on the size of its frame.
  const isFitted = useRef(false);
  const fittedTop = useRef(0);
  const onMove = useCallback<OnMove>(
    (event, view) => {
      // Only a person's pan or zoom has an event.
      if (event) {
        isFitted.current = false;
        return;
      }
      const { nodeLookup, width, height, minZoom, maxZoom } = store.getState();
      const bounds = getNodesBounds([...nodeLookup.keys()]);
      const fit = getViewportForBounds(bounds, width, height, minZoom, maxZoom, paddingBelow(fittedTop.current));
      isFitted.current =
        Math.abs(fit.x - view.x) < 1 && Math.abs(fit.y - view.y) < 1 && Math.abs(fit.zoom - view.zoom) < 0.001;
    },
    [store, getNodesBounds],
  );

  useEffect(() => {
    fittedTop.current = top;
    if (isFitted.current) void fitView({ padding: paddingBelow(top) });
  }, [top, width, height, fitView]);

  const fitViewOptions = useMemo<FitViewOptions>(() => ({ padding: paddingBelow(top) }), [top]);
  return { toolbarRef, onMove, fitViewOptions };
}
