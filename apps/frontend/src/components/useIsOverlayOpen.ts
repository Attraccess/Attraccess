import { useEffect, useState } from 'react';

// Popovers (menus, selects) are dialogs too; they carry `data-trigger`.
export const DIALOG_SELECTOR = '[role="dialog"]:not([data-trigger]), [role="alertdialog"]';

// Toasts must not count, or they would move themselves; a dialog still animating out does not count either.
const IGNORED_ANCESTORS = '[data-sonner-toaster], [data-exiting]';

/** Whether any drawer or modal dialog is open anywhere in the document. */
export function useIsOverlayOpen(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const update = () =>
      setIsOpen([...document.querySelectorAll(DIALOG_SELECTOR)].some((dialog) => !dialog.closest(IGNORED_ANCESTORS)));
    update();
    // React skips the re-render while the boolean stays the same.
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return isOpen;
}
