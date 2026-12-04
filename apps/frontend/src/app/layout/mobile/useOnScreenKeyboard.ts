import { useEffect, useState } from 'react';

// More than a browser toolbar or the accessory bar of a hardware keyboard takes.
const KEYBOARD_MIN_HEIGHT = 150;
// Longer than the keyboard takes to slide away. Only then does a viewport that stays short not count as a keyboard.
const CLOSING_KEYBOARD_GRACE_MS = 1000;
const NON_TEXT_INPUTS = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];

function isEditable(element: Element | null) {
  if (element instanceof HTMLInputElement) return !element.readOnly && !NON_TEXT_INPUTS.includes(element.type);
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  return element instanceof HTMLElement && (element.isContentEditable || element.contentEditable === 'true');
}

function isViewportShrunk() {
  const viewport = window.visualViewport;
  // The keyboard shrinks the visual viewport but not the layout viewport. Multiplying by the scale keeps
  // pinch-zoom from looking like a keyboard.
  return !!viewport && document.documentElement.clientHeight - viewport.height * viewport.scale > KEYBOARD_MIN_HEIGHT;
}

/** Whether the on-screen keyboard is currently open. */
export function useOnScreenKeyboard(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    let focusTimer: number | undefined;
    let graceTimer: number | undefined;
    const update = () => {
      window.clearTimeout(graceTimer);
      if (!isViewportShrunk()) {
        setIsOpen(false);
      } else if (isEditable(document.activeElement)) {
        setIsOpen(true);
      } else {
        // Focus left the field, but the keyboard is still sliding away: showing the bar now would make the page
        // jump. The viewport's next resize decides; the timer only covers a browser that never sends one.
        graceTimer = window.setTimeout(() => setIsOpen(false), CLOSING_KEYBOARD_GRACE_MS);
      }
    };
    // Moving between fields passes through "nothing focused"; look again once focus has settled.
    const updateSoon = () => {
      window.clearTimeout(focusTimer);
      // The bar must not flash while focus settles in the next field.
      window.clearTimeout(graceTimer);
      focusTimer = window.setTimeout(update, 50);
    };
    update();
    window.visualViewport?.addEventListener('resize', update);
    document.addEventListener('focusin', updateSoon);
    document.addEventListener('focusout', updateSoon);
    return () => {
      window.clearTimeout(focusTimer);
      window.clearTimeout(graceTimer);
      window.visualViewport?.removeEventListener('resize', update);
      document.removeEventListener('focusin', updateSoon);
      document.removeEventListener('focusout', updateSoon);
    };
  }, []);

  return isOpen;
}
