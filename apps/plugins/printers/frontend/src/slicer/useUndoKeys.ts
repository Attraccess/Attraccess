import { useEffect, useRef } from 'react';

/** Fields where the browser takes typed text back itself, and dialogs, which stand above what would change. */
const OWN_UNDO =
  'input:not([type=checkbox], [type=radio], [type=range]), textarea, select, [contenteditable=""], [contenteditable=true], [role=dialog], [role=alertdialog]';

/** Ctrl or Cmd with Z takes back, together with Shift it does again. */
export function useUndoKeys(undo: () => void, redo: () => void): void {
  const latest = useRef({ undo, redo });
  latest.current = { undo, redo };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return;
      if (event.defaultPrevented || (event.target instanceof Element && event.target.closest(OWN_UNDO))) return;
      event.preventDefault();
      if (event.shiftKey) latest.current.redo();
      else latest.current.undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
