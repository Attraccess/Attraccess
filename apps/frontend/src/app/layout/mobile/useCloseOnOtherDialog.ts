import { useEffect } from 'react';
import { DIALOG_SELECTOR } from '../../../components/useIsOverlayOpen';

/**
 * Closes the sheet with the given id as soon as another dialog opens, such as the donation prompt or a supervisor
 * approval. While the sheet is open the tab bar is part of the top layer, so it would stay reachable beside that
 * dialog, and the sheet would wait behind it.
 */
export function useCloseOnOtherDialog(sheetId: string, isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const closeIfCovered = () => {
      const sheet = document.getElementById(sheetId);
      // A dialog still animating out does not count.
      const isCovered = [...document.querySelectorAll(DIALOG_SELECTOR)].some(
        (dialog) => !sheet?.contains(dialog) && !dialog.closest('[data-exiting]'),
      );
      if (!isCovered) return;
      // React Aria reads the top layer once, when the other dialog hides the rest of the page. Without an opening
      // animation that happens before React re-renders the tab bar, so the attribute must go now.
      document.querySelector('[data-mobile-tab-bar]')?.removeAttribute('data-react-aria-top-layer');
      close();
    };
    const observer = new MutationObserver(closeIfCovered);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [sheetId, isOpen, close]);
}
