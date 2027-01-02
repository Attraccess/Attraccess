import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAfterPress } from './useAfterPress';

const mouse = { button: 0, pointerType: 'mouse' };
const touch = { button: 0, pointerType: 'touch' };
const pen = { button: 0, pointerType: 'pen' };

describe('useAfterPress', () => {
  const action = vi.fn();
  const pass = (milliseconds: number) => act(() => vi.advanceTimersByTime(milliseconds));
  const press = (pointer: typeof mouse) => fireEvent.pointerDown(document.body, pointer);
  const release = (pointer: typeof mouse) => fireEvent.pointerUp(document.body, pointer);

  beforeEach(() => {
    vi.useFakeTimers();
    action.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs at once while nothing is pressed', () => {
    const { result } = renderHook(() => useAfterPress());
    result.current(action);
    expect(action).toHaveBeenCalledOnce();
  });

  it('runs once, after the click that follows a mouse release', () => {
    const { result } = renderHook(() => useAfterPress());
    press(mouse);
    result.current(action);
    pass(5000);
    release(mouse);
    fireEvent.click(document.body);
    expect(action).not.toHaveBeenCalled();
    pass(1);
    expect(action).toHaveBeenCalledOnce();

    press(mouse);
    release(mouse);
    pass(1000);
    expect(action).toHaveBeenCalledOnce();
  });

  it.each([
    ['finger', touch],
    ['pen', pen],
  ])('waits for the late click of a %s', (_name, pointer) => {
    const { result } = renderHook(() => useAfterPress());
    press(pointer);
    release(pointer);
    pass(300);
    result.current(action);
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(document.body);
    expect(action).not.toHaveBeenCalled();
    pass(1);
    expect(action).toHaveBeenCalledOnce();
  });

  it('runs after a tap that never becomes a click', () => {
    const { result } = renderHook(() => useAfterPress());
    press(touch);
    release(touch);
    result.current(action);
    pass(399);
    expect(action).not.toHaveBeenCalled();
    pass(2);
    expect(action).toHaveBeenCalledOnce();
  });

  it('does not wait for the right mouse button', () => {
    const { result } = renderHook(() => useAfterPress());
    press({ ...mouse, button: 2 });
    result.current(action);
    expect(action).toHaveBeenCalledOnce();
  });

  it.each(['contextmenu', 'pointercancel', 'dragstart'])(
    'treats %s as the end of a press without a release',
    (type) => {
      const { result } = renderHook(() => useAfterPress());
      press(mouse);
      result.current(action);
      fireEvent(document.body, new Event(type, { bubbles: true }));
      pass(1);
      expect(action).toHaveBeenCalledOnce();

      result.current(action);
      expect(action).toHaveBeenCalledTimes(2);
    },
  );

  it('drops what is waiting when the page goes away', () => {
    const { result, unmount } = renderHook(() => useAfterPress());
    press(mouse);
    result.current(action);
    release(mouse);
    unmount();
    pass(1000);
    expect(action).not.toHaveBeenCalled();
  });
});
