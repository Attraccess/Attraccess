/** A smaller loss of height is the browser showing its own bars again, not an on-screen keyboard. */
const MIN_KEYBOARD_HEIGHT = 120;

// Centered, so the message below the field is visible too.
function showFocusedField() {
  const focused = document.activeElement;
  if (focused?.matches('input, textarea, [contenteditable="true"]')) focused.scrollIntoView({ block: 'center' });
}

// iOS Safari never shrinks the layout viewport (100vh / 100dvh) when the on-screen
// keyboard opens, so bottom-anchored UI — the chat composer — ends up behind it.
// visualViewport is the only signal for the area that is actually visible.
// Published as --vvh so the app shell can size itself against it, less the development-license banner above it
// (styles.css sets the same default before the first sync and without visualViewport).
export function trackVisualViewportHeight() {
  const viewport = window.visualViewport;
  if (!viewport) {
    return;
  }

  let height = viewport.height;
  const sync = () =>
    document.documentElement.style.setProperty(
      '--vvh',
      `calc(${viewport.height}px - var(--development-license-banner-height, 0px))`,
    );
  sync();
  viewport.addEventListener('resize', () => {
    sync();
    const isKeyboardOpened = viewport.scale === 1 && height - viewport.height > MIN_KEYBOARD_HEIGHT;
    height = viewport.height;
    // The shell just lost its lower part, and the field may have been there.
    if (isKeyboardOpened) showFocusedField();
  });

  // Safari also moves the whole page up to reveal the focused field. The shell already fits above the keyboard, so that
  // would leave its lower part blank and the field out of sight.
  viewport.addEventListener('scroll', () => {
    if (viewport.scale !== 1 || viewport.offsetTop <= 0) return;
    window.scrollTo(0, 0);
    showFocusedField();
  });
}
