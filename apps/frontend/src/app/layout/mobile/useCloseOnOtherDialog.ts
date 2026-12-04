import { useEffect } from 'react';

// Popovers (menus, selects) are dialogs too, but open from inside the sheet and belong to it.
const OTHER_DIALOGS = '[role="dialog"]:not([data-trigger]), [role="alertdialog"]';

/**
 * Closes the sheet with the given id as soon as another dialog opens, such as the donation prompt or a supervisor
 * approval. While the sheet is open the tab bar is part of the top layer, so it would stay reachable beside that
 * dialog, and the sheet would wait behind it.
 */
export function useCloseOnOtherDialog(sheetId: string, isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const closeIfCovered = () => {
      const isCovered = [...document.querySelectorAll(OTHER_DIALOGS)].some(
        (dialog) => dialog.id !== sheetId && !dialog.closest(`[id="${sheetId}"]`),
      );
      if (isCovered) close();
    };
    const observer = new MutationObserver(closeIfCovered);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [sheetId, isOpen, close]);
}
