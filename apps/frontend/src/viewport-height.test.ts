import { afterEach, expect, it, vi } from 'vitest';
import { trackVisualViewportHeight } from './viewport-height';

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.documentElement.style.removeProperty('--vvh');
});

function open() {
  const viewport = Object.assign(new EventTarget(), { height: 700, offsetTop: 0, scale: 1 });
  const scrollTo = vi.fn();
  vi.stubGlobal('visualViewport', viewport);
  vi.stubGlobal('scrollTo', scrollTo);
  const field = document.body.appendChild(document.createElement('input'));
  field.scrollIntoView = vi.fn();
  field.focus();
  trackVisualViewportHeight();
  return { viewport, scrollTo, field };
}

it('publishes the height above the on-screen keyboard', () => {
  const { viewport } = open();
  expect(document.documentElement.style.getPropertyValue('--vvh')).toContain('700px');
  viewport.height = 380;
  viewport.dispatchEvent(new Event('resize'));
  expect(document.documentElement.style.getPropertyValue('--vvh')).toContain('380px');
});

it('shows the focused field when the keyboard opens over it, not when the browser bars return', () => {
  const { viewport, field } = open();
  viewport.height = 620;
  viewport.dispatchEvent(new Event('resize'));
  expect(field.scrollIntoView).not.toHaveBeenCalled();
  viewport.height = 380;
  viewport.dispatchEvent(new Event('resize'));
  expect(field.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
});

it('moves the page back when the keyboard shifts it, and keeps the focused field in view', () => {
  const { viewport, scrollTo, field } = open();
  viewport.offsetTop = 160;
  viewport.dispatchEvent(new Event('scroll'));
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
  expect(field.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
});

it('leaves a zoomed page where the visitor moved it', () => {
  const { viewport, scrollTo } = open();
  Object.assign(viewport, { offsetTop: 160, scale: 2 });
  viewport.dispatchEvent(new Event('scroll'));
  expect(scrollTo).not.toHaveBeenCalled();
});
