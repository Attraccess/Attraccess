import { useEffect, useState } from 'react';

// More than a browser toolbar or the accessory bar of a hardware keyboard takes.
const KEYBOARD_MIN_HEIGHT = 150;
const NON_TEXT_INPUTS = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];

function isEditable(element: Element | null) {
  if (element instanceof HTMLInputElement) return !element.readOnly && !NON_TEXT_INPUTS.includes(element.type);
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  return element instanceof HTMLElement && (element.isContentEditable || element.contentEditable === 'true');
}

function isKeyboardOpen() {
  const viewport = window.visualViewport;
  if (!viewport || !isEditable(document.activeElement)) return false;
  // The keyboard shrinks the visual viewport but not the layout viewport. Multiplying by the scale keeps
  // pinch-zoom from looking like a keyboard.
  return document.documentElement.clientHeight - viewport.height * viewport.scale > KEYBOARD_MIN_HEIGHT;
}

/** Whether the on-screen keyboard is currently open. */
export function useOnScreenKeyboard(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const update = () => setIsOpen(isKeyboardOpen());
    // Moving between fields passes through "nothing focused"; look again once focus has settled.
    const updateSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 50);
    };
    update();
    window.visualViewport?.addEventListener('resize', update);
    document.addEventListener('focusin', updateSoon);
    document.addEventListener('focusout', updateSoon);
    return () => {
      window.clearTimeout(timer);
      window.visualViewport?.removeEventListener('resize', update);
      document.removeEventListener('focusin', updateSoon);
      document.removeEventListener('focusout', updateSoon);
    };
  }, []);

  return isOpen;
}
