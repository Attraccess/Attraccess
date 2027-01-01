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

  const sync = () =>
    document.documentElement.style.setProperty(
      '--vvh',
      `calc(${viewport.height}px - var(--development-license-banner-height, 0px))`,
    );
  sync();
  viewport.addEventListener('resize', sync);

  // Safari also moves the whole page up to reveal the focused field. The shell already fits above the keyboard, so that
  // would leave its lower part blank and the field out of sight. Move the page back and center the field in the shell,
  // where the message below it is visible too.
  viewport.addEventListener('scroll', () => {
    if (viewport.scale !== 1 || viewport.offsetTop <= 0) return;
    window.scrollTo(0, 0);
    document.activeElement?.scrollIntoView({ block: 'center' });
  });
}
