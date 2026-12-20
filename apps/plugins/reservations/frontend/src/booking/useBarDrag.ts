import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { startNear } from '../lib/bookingTime';
import type { BookingDay } from '../lib/types';

/** Pointer movement, in pixels, below which a press stays a click. */
const DRAG_THRESHOLD_PX = 4;

interface Options {
  day: BookingDay;
  /** The bar's first and last instant, in milliseconds. */
  from: number;
  to: number;
  /** The start selected now. */
  selected: string | undefined;
  onPick?: (startTime: string) => void;
  /** The start under the pointer while dragging, `null` when the drag ends. */
  onPreview?: (startTime: string | null) => void;
}

interface Press {
  pointerId: number;
  x: number;
  moved: boolean;
}

/**
 * Click and drag on the `DayTimeline` bar. A click picks the free start closest to it, as before. A drag shows the
 * start under the pointer as a preview and picks it once, on release; a cancelled drag picks nothing.
 */
export function useBarDrag({ day, from, to, selected, onPick, onPreview }: Readonly<Options>) {
  const press = useRef<Press | null>(null);
  /** Set when a drag ended, so the click the browser sends after it picks nothing more. */
  const dragged = useRef(false);
  const latestPreview = useRef(onPreview);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    latestPreview.current = onPreview;
  });

  const show = (start: string | null) => {
    setPreview(start);
    latestPreview.current?.(start);
  };

  /**
   * What a drag depends on. Every pick asks the server again and gets a new but often equal day back, so the drag
   * follows the free starts, not the object that carries them.
   */
  const freeStarts = `${day.date} ${day.durationMinutes} ${day.starts.join(' ')}`;

  // The free starts are only good for the day they came with: other free starts, or leaving, end the drag.
  useEffect(
    () => () => {
      if (!press.current) return;
      // The click after the release of a dropped drag picks nothing either.
      dragged.current = press.current.moved;
      press.current = null;
      setPreview(null);
      latestPreview.current?.(null);
    },
    [freeStarts],
  );

  const startAt = (element: HTMLElement, clientX: number) => {
    const bar = element.getBoundingClientRect();
    const share = bar.width > 0 ? Math.min(Math.max((clientX - bar.left) / bar.width, 0), 1) : 0;
    return startNear(day, from + share * (to - from));
  };

  const ownPress = (event: PointerEvent<HTMLElement>) =>
    press.current !== null && press.current.pointerId === event.pointerId ? press.current : null;

  /** Ends a drag that did not end with a release over the bar: the preview goes, nothing is picked. */
  const drop = () => {
    const current = press.current;
    press.current = null;
    // The click a browser may still send after it picks nothing either.
    dragged.current = current?.moved ?? false;
    if (current?.moved) show(null);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    dragged.current = false;
    // A preview left from a drag that never ended goes before a new press.
    if (preview !== null) show(null);
    if (!onPick || !event.isPrimary || event.button !== 0 || day.starts.length === 0) return;
    // Moves outside the bar still belong to this drag.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    press.current = { pointerId: event.pointerId, x: event.clientX, moved: false };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = ownPress(event);
    if (!current) return;
    // The mouse button came up where the bar never heard of it (another window, a lost capture): the drag is over.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      drop();
      return;
    }
    if (!current.moved && Math.abs(event.clientX - current.x) < DRAG_THRESHOLD_PX) return;
    current.moved = true;
    show(startAt(event.currentTarget, event.clientX));
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = ownPress(event);
    if (!current) return;
    press.current = null;
    // Without movement it is a click, and the click handler picks.
    if (!current.moved) return;
    dragged.current = true;
    const start = startAt(event.currentTarget, event.clientX);
    show(null);
    if (start && start !== selected) onPick?.(start);
  };

  const onPointerCancel = (event: PointerEvent<HTMLElement>) => {
    if (!ownPress(event)) return;
    press.current = null;
    show(null);
  };

  /** The bar lost the pointer without a release or a cancel, so the moves that follow are no drag any more. */
  const onLostPointerCapture = (event: PointerEvent<HTMLElement>) => {
    if (ownPress(event)) drop();
  };

  const onClick = (event: MouseEvent<HTMLElement>) => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    const start = startAt(event.currentTarget, event.clientX);
    if (start) onPick?.(start);
  };

  return {
    preview,
    handlers: onPick
      ? { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture, onClick }
      : {},
  };
}
