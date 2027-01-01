import { isEditable, isViewportShrunk } from './utils/onScreenKeyboard';

/** How long after a tap into a field, or its focus, the browser may still be opening the keyboard and moving the page for it. */
const REVEAL_MS = 1000;

/**
 * Centers the field in its scroll containers, so the message below it is visible too. Not with scrollIntoView: where
 * they cannot scroll far enough, that moves the whole page and leaves a blank strip above the keyboard.
 */
function showField(field: HTMLElement) {
  for (let parent = field.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.scrollHeight <= parent.clientHeight || !/auto|scroll/.test(getComputedStyle(parent).overflowY)) continue;
    const box = field.getBoundingClientRect();
    const area = parent.getBoundingClientRect();
    // Centering a field taller than the free area could hide the line being typed.
    if (box.height > area.height) return;
    parent.scrollTop += box.top + box.height / 2 - (area.top + area.height / 2);
  }
}

// iOS Safari never shrinks the layout viewport (100vh / 100dvh) when the on-screen
// keyboard opens, so bottom-anchored UI — the chat composer — ends up behind it.
// visualViewport is the only signal for the area that is actually visible.
// Published as --vvh so the app shell can size itself against it, less the development-license banner above it
// (styles.css sets the same default before the first sync and without visualViewport).
/** Fits the app to the visible part of the page, and keeps the field being typed in visible when the keyboard opens. */
export function trackVisualViewportHeight() {
  const viewport = window.visualViewport;
  if (!viewport) {
    return;
  }

  let revealUntil = 0;
  // Only right after it took focus or the keyboard opened: later on, the visitor may have scrolled away from the field on purpose.
  const showFocusedField = () => {
    const focused = document.activeElement;
    if (isEditable(focused) && performance.now() < revealUntil) showField(focused);
  };
  const startReveal = () => {
    revealUntil = performance.now() + REVEAL_MS;
  };
  document.addEventListener('focusin', startReveal);
  // A field that had the focus already, without a keyboard: after a failed registration, for example.
  document.addEventListener('pointerup', ({ target }) => {
    if (target === document.activeElement) startReveal();
  });

  const sync = () =>
    document.documentElement.style.setProperty(
      '--vvh',
      // Times the scale: a pinch-zoomed page shows less of itself, but must not lose its lower part.
      `calc(${Math.round(viewport.height * viewport.scale)}px - var(--development-license-banner-height, 0px))`,
    );
  sync();
  let wasShrunk = isViewportShrunk();
  viewport.addEventListener('resize', () => {
    sync();
    const isShrunk = isViewportShrunk();
    if (isShrunk && !wasShrunk) startReveal();
    wasShrunk = isShrunk;
    // The shell just lost its lower part, and the field may have been there.
    if (viewport.scale === 1 && isShrunk) showFocusedField();
  });

  // Safari also moves the whole page up to reveal the focused field. The shell already fits above the keyboard, so that
  // would leave its lower part blank and the field out of sight.
  viewport.addEventListener('scroll', () => {
    if (viewport.scale !== 1 || viewport.offsetTop <= 0) return;
    window.scrollTo(0, 0);
    showFocusedField();
  });
}
