import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookingDay, TimeSpan } from '../lib/types';
import { berlin, bookingDayFixture } from '../test-utils';
import { DayTimeline } from './DayTimeline';

afterEach(cleanup);

/** 08:00 to 20:00, free from 8, 9, 12 and 15 o'clock for one hour; reserved 10–12, maintenance from 16. */
const day = (extra: Partial<BookingDay> = {}) =>
  bookingDayFixture({ date: '2030-01-15', durationMinutes: '60' }, [8, 9, 12, 15], extra);
const hour = (start: number): TimeSpan => ({ startTime: berlin(start), endTime: berlin(start + 1) });

function mount(props: Partial<Parameters<typeof DayTimeline>[0]> = {}) {
  const onPick = vi.fn();
  const onPreview = vi.fn();
  const view = render(
    <DayTimeline
      day={day()}
      timezone="Europe/Berlin"
      span={hour(8)}
      onPick={onPick}
      onPreview={onPreview}
      {...props}
    />,
  );
  const bar = screen.getByRole('img');
  // 100 px per hour from 08:00, 48 px high.
  bar.getBoundingClientRect = () => ({ left: 0, right: 1200, width: 1200, top: 0, bottom: 48, height: 48 }) as DOMRect;
  bar.setPointerCapture = vi.fn();
  return { bar, onPick, onPreview, view };
}

/** Where the selected block starts, in hours after 08:00. */
const selectedAt = () => {
  const block = document.querySelector<HTMLElement>('[data-cy="reservations-booking-timeline-selected"]');
  return block ? Math.round((parseFloat(block.style.left) / 100) * 12 * 100) / 100 : null;
};

const press = (bar: HTMLElement, clientX: number) =>
  fireEvent.pointerDown(bar, { clientX, pointerId: 1, isPrimary: true, button: 0 });
const move = (bar: HTMLElement, clientX: number) => fireEvent.pointerMove(bar, { clientX, pointerId: 1 });
const release = (bar: HTMLElement, clientX: number) => {
  fireEvent.pointerUp(bar, { clientX, pointerId: 1 });
  // Browsers send a click after the release.
  fireEvent.click(bar, { clientX });
};

describe('DayTimeline', () => {
  it('moves the selection along with a drag and picks the free start once, on release', () => {
    const { bar, onPick, onPreview } = mount();
    press(bar, 50);
    move(bar, 400);
    // 12:00 is under the pointer: its middle (12:30) is closest to 12:00.
    expect(selectedAt()).toBe(4);
    expect(onPreview).toHaveBeenLastCalledWith(berlin(12));
    move(bar, 720);
    expect(selectedAt()).toBe(7);
    expect(onPreview).toHaveBeenLastCalledWith(berlin(15));
    expect(onPick).not.toHaveBeenCalled();
    release(bar, 720);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(berlin(15));
    expect(onPreview).toHaveBeenLastCalledWith(null);
  });

  it('only lands on free starts and jumps over the reserved time', () => {
    const { bar } = mount();
    press(bar, 50);
    const seen = new Set<number | null>();
    for (let x = 50; x <= 1200; x += 10) {
      move(bar, x);
      seen.add(selectedAt());
    }
    expect([...seen]).toEqual([0, 1, 4, 7]);
  });

  it('keeps the edge-most free start, with no error, when the pointer leaves the bar sideways', () => {
    const { bar, onPick } = mount({ span: hour(12) });
    press(bar, 450);
    move(bar, 5000);
    expect(selectedAt()).toBe(7);
    move(bar, -800);
    expect(selectedAt()).toBe(0);
    release(bar, -800);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(berlin(8));
  });

  it('picks nothing when the drag ends on the start already selected', () => {
    const { bar, onPick } = mount();
    press(bar, 50);
    move(bar, 600);
    move(bar, 60);
    release(bar, 60);
    expect(onPick).not.toHaveBeenCalled();
    expect(selectedAt()).toBe(0);
  });

  it('still picks the closest free start with a click', () => {
    const { bar, onPick, onPreview } = mount();
    press(bar, 720);
    move(bar, 722);
    release(bar, 722);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(berlin(15));
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('restores the selection and picks nothing when the drag is cancelled', () => {
    const { bar, onPick, onPreview } = mount();
    press(bar, 50);
    move(bar, 720);
    expect(selectedAt()).toBe(7);
    fireEvent.pointerCancel(bar, { pointerId: 1 });
    expect(selectedAt()).toBe(0);
    expect(onPreview).toHaveBeenLastCalledWith(null);
    move(bar, 400);
    fireEvent.pointerUp(bar, { clientX: 400, pointerId: 1 });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('ends the drag when the bar loses the pointer without a release, so a later hover moves nothing', () => {
    const { bar, onPick, onPreview } = mount();
    press(bar, 50);
    move(bar, 720);
    fireEvent.lostPointerCapture(bar, { pointerId: 1 });
    expect(selectedAt()).toBe(0);
    expect(onPreview).toHaveBeenLastCalledWith(null);
    move(bar, 400);
    expect(selectedAt()).toBe(0);
    // The next click picks where it lands, and nothing of the old drag is left on the bar.
    press(bar, 1050);
    release(bar, 1050);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(berlin(15));
    expect(selectedAt()).toBe(0);
  });

  it('ends the drag when the mouse moves with no button held', () => {
    const { bar, onPick } = mount();
    press(bar, 50);
    move(bar, 720);
    fireEvent.pointerMove(bar, { clientX: 400, pointerId: 1, pointerType: 'mouse', buttons: 0 });
    expect(selectedAt()).toBe(0);
    fireEvent.pointerUp(bar, { clientX: 400, pointerId: 1 });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('drops the drag when the free starts change under it', () => {
    const { bar, onPick, onPreview, view } = mount();
    press(bar, 50);
    move(bar, 720);
    // Somebody else took 15:00.
    const taken = bookingDayFixture({ date: '2030-01-15', durationMinutes: '60' }, [8, 9, 12]);
    view.rerender(
      <DayTimeline day={taken} timezone="Europe/Berlin" span={hour(8)} onPick={onPick} onPreview={onPreview} />,
    );
    expect(selectedAt()).toBe(0);
    expect(onPreview).toHaveBeenLastCalledWith(null);
    release(bar, 720);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('keeps the drag when the day is asked again and comes back with the same free starts', () => {
    const { bar, onPick, view } = mount();
    press(bar, 50);
    move(bar, 400);
    // The answer to the pick before this drag: a new object for the same day.
    view.rerender(<DayTimeline day={day()} timezone="Europe/Berlin" span={hour(8)} onPick={onPick} />);
    expect(selectedAt()).toBe(4);
    move(bar, 720);
    expect(selectedAt()).toBe(7);
    release(bar, 720);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(berlin(15));
  });

  it('moves only the new time, not the dashed current one', () => {
    const { bar } = mount({ current: hour(9) });
    const dashed = document.querySelector<HTMLElement>('[data-cy="reservations-booking-timeline-current"]');
    const before = dashed?.style.left;
    press(bar, 50);
    move(bar, 720);
    expect(selectedAt()).toBe(7);
    expect(dashed?.style.left).toBe(before);
  });

  it('cannot be dragged without free starts', () => {
    const { bar, onPick, onPreview } = mount({ day: day({ starts: [] }), span: null });
    press(bar, 50);
    move(bar, 720);
    release(bar, 720);
    expect(selectedAt()).toBeNull();
    expect(onPreview).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
    // Nothing to grab, so no grab cursor either.
    expect(bar.className).not.toContain('cursor-grab');
  });

  it('is a plain picture without onPick', () => {
    const { bar, onPreview } = mount({ onPick: undefined });
    expect(bar.className).not.toContain('cursor-grab');
    press(bar, 50);
    move(bar, 720);
    release(bar, 720);
    expect(selectedAt()).toBe(0);
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('shows a grab cursor and keeps vertical scrolling and pinch-zoom on an interactive bar', () => {
    const { bar } = mount();
    expect(bar.className).toContain('rv:cursor-grab');
    expect(bar.className).toContain('rv:touch-pan-y');
    expect(bar.className).toContain('rv:touch-pinch-zoom');
    expect(bar.className).toContain('rv:select-none');
  });

  it('holds the pointer from the press on, so moves off the bar still drag', () => {
    const { bar } = mount();
    press(bar, 50);
    expect(bar.setPointerCapture).toHaveBeenCalledWith(1);
  });

  it('does not hold the pointer when there is nothing to pick', () => {
    const { bar } = mount({ day: day({ starts: [] }), span: null });
    press(bar, 50);
    expect(bar.setPointerCapture).not.toHaveBeenCalled();
  });

  it('picks nothing with the click a browser sends after a drag that lost the pointer', () => {
    const { bar, onPick } = mount();
    press(bar, 50);
    move(bar, 720);
    fireEvent.lostPointerCapture(bar, { pointerId: 1 });
    release(bar, 720);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('ignores other buttons than the main one', () => {
    const { bar, onPick, onPreview } = mount();
    fireEvent.pointerDown(bar, { clientX: 50, pointerId: 1, isPrimary: true, button: 2 });
    move(bar, 720);
    fireEvent.pointerUp(bar, { clientX: 720, pointerId: 1 });
    expect(onPreview).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('leaves a running drag alone when another pointer touches the bar', () => {
    const { bar, onPick } = mount();
    press(bar, 50);
    move(bar, 400);
    // A second finger, or a palm next to a pen.
    fireEvent.pointerDown(bar, { clientX: 1050, pointerId: 2, isPrimary: true, button: 0 });
    expect(selectedAt()).toBe(4);
    fireEvent.pointerMove(bar, { clientX: 1050, pointerId: 2 });
    fireEvent.pointerUp(bar, { clientX: 1050, pointerId: 2 });
    expect(selectedAt()).toBe(4);
    expect(onPick).not.toHaveBeenCalled();
    release(bar, 400);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(berlin(12));
  });

  it('picks nothing when a press is let go of off the bar without moving along it', () => {
    const { bar, onPick } = mount();
    press(bar, 720);
    // Straight down, off the bar: the bar holds the pointer, so the browser still sends it the click.
    fireEvent.pointerMove(bar, { clientX: 720, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(bar, { clientX: 720, clientY: 200, pointerId: 1 });
    fireEvent.click(bar, { clientX: 720, clientY: 200 });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('still picks with a tap that drifts a little past the edge of the bar', () => {
    const { bar, onPick } = mount();
    fireEvent.pointerDown(bar, { clientX: 720, clientY: 46, pointerId: 1, isPrimary: true, button: 0 });
    fireEvent.pointerUp(bar, { clientX: 721, clientY: 50, pointerId: 1 });
    fireEvent.click(bar, { clientX: 721, clientY: 50 });
    expect(onPick).toHaveBeenCalledExactlyOnceWith(berlin(15));
  });

  it('ends the drag when the bar stops taking picks, as while another day loads', () => {
    const { bar, onPick, onPreview, view } = mount();
    press(bar, 50);
    move(bar, 720);
    view.rerender(<DayTimeline day={day()} timezone="Europe/Berlin" span={null} onPreview={onPreview} />);
    expect(onPreview).toHaveBeenLastCalledWith(null);
    expect(selectedAt()).toBeNull();
    release(bar, 720);
    expect(onPick).not.toHaveBeenCalled();
  });
});
