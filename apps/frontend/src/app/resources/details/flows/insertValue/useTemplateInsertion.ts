import { useCallback, useLayoutEffect, useRef } from 'react';
import { insertAtCaret, type TextSelection } from './insertAtCaret';

type TextInput = HTMLInputElement | HTMLTextAreaElement;

/**
 * Inserts expressions into a text field at its caret: the last position the caret had in it, which stays known while
 * the picker has the focus, or the end when the field never had one. Afterwards the caret stands after the insertion.
 */
export function useTemplateInsertion<T extends TextInput>(value: string, onChange: (next: string) => void) {
  const inputRef = useRef<T>(null);
  const selection = useRef<TextSelection | null>(null);
  const pendingCaret = useRef<number | null>(null);

  const rememberCaret = useCallback(() => {
    const input = inputRef.current;
    if (input?.selectionStart == null) return;
    selection.current = { start: input.selectionStart, end: input.selectionEnd ?? input.selectionStart };
  }, []);

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const input = inputRef.current;
    if (caret === null || !input) return;
    pendingCaret.current = null;
    input.focus();
    input.setSelectionRange(caret, caret);
    selection.current = { start: caret, end: caret };
  });

  const insert = useCallback(
    (expression: string) => {
      const next = insertAtCaret(value, expression, selection.current);
      pendingCaret.current = next.caret;
      onChange(next.value);
    },
    [value, onChange],
  );

  /** Focuses the field; the browser keeps its caret where it was. */
  const focusField = useCallback(() => inputRef.current?.focus(), []);

  /** Spread on the field's input or text area, with `inputRef` as its ref. */
  const caretProps = { onSelect: rememberCaret, onBlur: rememberCaret, onKeyUp: rememberCaret };
  return { inputRef, caretProps, insert, focusField };
}
