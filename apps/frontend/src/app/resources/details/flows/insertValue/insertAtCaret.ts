export interface TextSelection {
  start: number;
  end: number;
}

/**
 * Puts `insertion` in place of the selected text, or at the end when the field never had a caret. Returns the new text
 * and the caret position after the insertion.
 */
export function insertAtCaret(
  text: string,
  insertion: string,
  selection: TextSelection | null | undefined,
): { value: string; caret: number } {
  const clamp = (position: number) => Math.min(Math.max(position, 0), text.length);
  const start = selection ? clamp(Math.min(selection.start, selection.end)) : text.length;
  const end = selection ? clamp(Math.max(selection.start, selection.end)) : text.length;
  return { value: text.slice(0, start) + insertion + text.slice(end), caret: start + insertion.length };
}
