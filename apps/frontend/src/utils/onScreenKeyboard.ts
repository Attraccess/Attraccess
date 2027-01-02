// More than a browser toolbar or the accessory bar of a hardware keyboard takes.
const KEYBOARD_MIN_HEIGHT = 150;
const NON_TEXT_INPUTS = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];

/** Whether typing goes into `element`, so that a phone shows its keyboard for it. */
export function isEditable(element: Element | null): element is HTMLElement {
  if (element instanceof HTMLInputElement) return !element.readOnly && !NON_TEXT_INPUTS.includes(element.type);
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  return element instanceof HTMLElement && (element.isContentEditable || element.contentEditable === 'true');
}

/** Whether something as tall as an on-screen keyboard covers the bottom of the page. */
export function isViewportShrunk(): boolean {
  const viewport = window.visualViewport;
  // The keyboard shrinks the visual viewport but not the layout viewport. Multiplying by the scale keeps
  // pinch-zoom from looking like a keyboard.
  return !!viewport && document.documentElement.clientHeight - viewport.height * viewport.scale > KEYBOARD_MIN_HEIGHT;
}
