import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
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

  useLayoutEffect(() => {
    latestPreview.current = onPreview;
  });

  const show = useCallback((start: string | null) => {
    setPreview(start);
    latestPreview.current?.(start);
  }, []);

  /**
   * What a drag depends on. Every pick asks the server again and gets a new but often equal day back, so the drag
   * follows the free starts, not the object that carries them. A bar that stops taking picks (while a day loads)
   * ends it too.
   */
  const dragKey = JSON.stringify([day.date, day.durationMinutes, day.starts, onPick !== undefined]);

  const startAt = (element: HTMLElement, clientX: number) => {
    const bar = element.getBoundingClientRect();
    const share = bar.width > 0 ? Math.min(Math.max((clientX - bar.left) / bar.width, 0), 1) : 0;
    return startNear(day, from + share * (to - from));
  };

  /** Whether a release is on the bar, give or take a click's jitter, so a tap that drifts past an edge still counts. */
  const onBar = (element: HTMLElement, clientX: number, clientY: number) => {
    const bar = element.getBoundingClientRect();
    const slack = DRAG_THRESHOLD_PX;
    return (
      clientX >= bar.left - slack &&
      clientX <= bar.right + slack &&
      clientY >= bar.top - slack &&
      clientY <= bar.bottom + slack
    );
  };

  const ownPress = (event: PointerEvent<HTMLElement>) =>
    press.current !== null && press.current.pointerId === event.pointerId ? press.current : null;

  /**
   * Ends the press without picking: the preview goes. After a drag, the click a browser may still send picks nothing
   * either.
   */
  const end = useCallback(() => {
    const current = press.current;
    if (!current) return;
    press.current = null;
    dragged.current = current.moved;
    if (current.moved) show(null);
  }, [show]);

  // Only a cleanup: other free starts, a bar that stops taking picks, or leaving end the drag, before the next paint.
  useLayoutEffect(() => end, [dragKey, end]);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    // A second finger, or a palm next to a pen, leaves the running drag alone.
    if (press.current && press.current.pointerId !== event.pointerId) return;
    // A press of the same pointer whose drag never ended leaves nothing of it behind.
    end();
    dragged.current = false;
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
      end();
      return;
    }
    if (!current.moved && Math.abs(event.clientX - current.x) < DRAG_THRESHOLD_PX) return;
    current.moved = true;
    show(startAt(event.currentTarget, event.clientX));
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = ownPress(event);
    if (!current) return;
    end();
    // Without movement it is a click, and the click handler picks: the bar holds the pointer, so the browser sends the
    // click to it. A press let go of off the bar picked nothing before the bar held the pointer, and still does not.
    if (!current.moved) {
      dragged.current = !onBar(event.currentTarget, event.clientX, event.clientY);
      return;
    }
    const start = startAt(event.currentTarget, event.clientX);
    if (start && start !== selected) onPick?.(start);
  };

  const onPointerCancel = (event: PointerEvent<HTMLElement>) => {
    if (ownPress(event)) end();
  };

  /** The bar lost the pointer without a release or a cancel, so the moves that follow are no drag any more. */
  const onLostPointerCapture = (event: PointerEvent<HTMLElement>) => {
    if (ownPress(event)) end();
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
