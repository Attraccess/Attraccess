import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { trackVisualViewportHeight } from './viewport-height';

const WINDOW_HEIGHT = 700;
const KEYBOARD_OPEN = { height: 380 };
let now = 0;

beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(WINDOW_HEIGHT);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.documentElement.style.removeProperty('--vvh');
});

const box = (top: number, height: number) => ({ top, height }) as DOMRect;

/** A page whose scroll container is 380 high, with `element` focused 600 below its top: centred at scrollTop 430. */
function open({ element = document.createElement('input') as HTMLElement, height = 40 } = {}) {
  const viewport = Object.assign(new EventTarget(), { height: WINDOW_HEIGHT, offsetTop: 0, scale: 1 });
  const scrollTo = vi.fn();
  vi.stubGlobal('visualViewport', viewport);
  vi.stubGlobal('scrollTo', scrollTo);
  trackVisualViewportHeight();

  const scroller = document.body.appendChild(document.createElement('div'));
  scroller.style.overflowY = 'auto';
  Object.defineProperties(scroller, { clientHeight: { value: 380 }, scrollHeight: { value: 2000 } });
  scroller.getBoundingClientRect = () => box(0, 380);
  scroller.appendChild(element);
  element.getBoundingClientRect = () => box(600 - scroller.scrollTop, height);
  const scrollIntoView = vi.fn();
  element.scrollIntoView = scrollIntoView;
  element.focus();

  const change = (type: 'resize' | 'scroll', values: Partial<typeof viewport>) => {
    Object.assign(viewport, values);
    viewport.dispatchEvent(new Event(type));
  };
  return { change, scrollTo, scroller, scrollIntoView, element };
}

it('publishes the height above the on-screen keyboard', () => {
  const { change } = open();
  expect(document.documentElement.style.getPropertyValue('--vvh')).toContain('700px');
  change('resize', KEYBOARD_OPEN);
  expect(document.documentElement.style.getPropertyValue('--vvh')).toContain('380px');
});

it('keeps the height while the page is pinch-zoomed', () => {
  const { change } = open();
  change('resize', { height: 350, scale: 2 });
  expect(document.documentElement.style.getPropertyValue('--vvh')).toContain('700px');
});

it('centers the focused field when the keyboard opens over it, not when the browser bars return', () => {
  const { change, scroller, scrollIntoView } = open();
  change('resize', { height: 620 });
  expect(scroller.scrollTop).toBe(0);
  change('resize', KEYBOARD_OPEN);
  expect(scroller.scrollTop).toBe(430);
  // It would also move the page itself, and with it the app's header out of sight.
  expect(scrollIntoView).not.toHaveBeenCalled();
});

it('moves the page back when the keyboard shifts it, and keeps the focused field in view', () => {
  const { change, scrollTo, scroller } = open();
  change('scroll', { offsetTop: 160 });
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
  expect(scroller.scrollTop).toBe(430);
});

it('does not pull visitors back to the field after they scrolled away from it', () => {
  const { change, scroller } = open();
  change('resize', KEYBOARD_OPEN);
  scroller.scrollTop = 900;
  now = 5000;
  change('scroll', { offsetTop: 160 });
  change('resize', { height: 400, offsetTop: 0 });
  expect(scroller.scrollTop).toBe(900);
});

it('shows a field that had the focus long before the keyboard opens', () => {
  const { change, scroller } = open();
  now = 5000;
  change('resize', KEYBOARD_OPEN);
  expect(scroller.scrollTop).toBe(430);
});

it('shows a field that had the focus already when a tap makes the page move', () => {
  const { change, scroller, element } = open();
  now = 5000;
  element.dispatchEvent(new Event('pointerup', { bubbles: true }));
  change('scroll', { offsetTop: 160 });
  expect(scroller.scrollTop).toBe(430);
});

it('leaves a zoomed page where the visitor moved it', () => {
  const { change, scrollTo, scroller } = open();
  change('scroll', { offsetTop: 160, scale: 2 });
  change('resize', { height: 200 });
  expect(scrollTo).not.toHaveBeenCalled();
  expect(scroller.scrollTop).toBe(0);
});

it.each([
  ['a control that opens no keyboard', { element: document.createElement('button') }],
  ['a text area taller than the free area', { element: document.createElement('textarea'), height: 400 }],
])('does not scroll for %s', (_name, options) => {
  const { change, scroller } = open(options);
  change('resize', KEYBOARD_OPEN);
  expect(scroller.scrollTop).toBe(0);
});
