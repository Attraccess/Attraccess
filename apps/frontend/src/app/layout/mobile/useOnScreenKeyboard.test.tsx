import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useOnScreenKeyboard } from './useOnScreenKeyboard';

function Page() {
  const isKeyboardOpen = useOnScreenKeyboard();
  return (
    <>
      <input aria-label="Message" />
      <input aria-label="Subject" />
      <input aria-label="Agree" type="checkbox" />
      <input aria-label="Code" readOnly />
      <button type="button" aria-label="Send">
        Send
      </button>
      {!isKeyboardOpen && <nav aria-label="Tab bar" />}
    </>
  );
}

function stubViewport(height: number, scale = 1) {
  const viewport = Object.assign(new EventTarget(), { height, scale });
  vi.stubGlobal('visualViewport', viewport);
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 800 });
  return (next: number) => {
    viewport.height = next;
    act(() => void viewport.dispatchEvent(new Event('resize')));
  };
}

const tabBarShown = () => screen.queryByRole('navigation', { name: 'Tab bar' }) !== null;
const focus = (name: string) => act(() => screen.getByLabelText(name).focus());
// Lets the hook look again after a focus change.
const settle = (ms = 60) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  // Back to the prototype's getter.
  delete (document.documentElement as { clientHeight?: number }).clientHeight;
});

describe('useOnScreenKeyboard', () => {
  it('hides the tab bar while a text field has the keyboard open', () => {
    const resize = stubViewport(800);
    render(<Page />);
    focus('Message');

    resize(450);
    expect(tabBarShown()).toBe(false);

    resize(800);
    expect(tabBarShown()).toBe(true);
  });

  it('keeps the bar hidden while the keyboard slides away after the field loses focus', () => {
    const resize = stubViewport(800);
    render(<Page />);
    focus('Message');
    resize(450);

    act(() => screen.getByLabelText('Message').blur());
    settle(100);
    expect(tabBarShown()).toBe(false);

    resize(800);
    expect(tabBarShown()).toBe(true);
  });

  it('brings the bar back if the viewport never grows again', () => {
    const resize = stubViewport(800);
    render(<Page />);
    focus('Message');
    resize(450);

    act(() => screen.getByLabelText('Message').blur());
    settle(1100);

    expect(tabBarShown()).toBe(true);
  });

  it('keeps the bar hidden while focus moves from one field to the next', () => {
    const resize = stubViewport(800);
    render(<Page />);
    focus('Message');
    resize(450);

    act(() => screen.getByLabelText('Message').blur());
    focus('Subject');
    settle(1100);

    expect(tabBarShown()).toBe(false);
  });

  it.each(['Agree', 'Code', 'Send'])('keeps the bar while %s, which takes no typing, has focus', (name) => {
    const resize = stubViewport(800);
    render(<Page />);
    focus(name);
    settle();

    resize(450);

    expect(tabBarShown()).toBe(true);
  });

  it.each([
    ['a hardware keyboard, which only adds a small accessory bar', 740, 1],
    ['pinch zoom', 400, 2],
  ])('keeps the bar for %s', (_case, height, scale) => {
    const resize = stubViewport(800, scale);
    render(<Page />);
    focus('Message');

    resize(height);

    expect(tabBarShown()).toBe(true);
  });

  it('keeps the bar while no text field has focus', () => {
    const resize = stubViewport(800);
    render(<Page />);

    resize(450);

    expect(tabBarShown()).toBe(true);
  });
});
