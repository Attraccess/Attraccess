import { useEffect, useState } from 'react';

// Popovers (menus, selects) are dialogs too, but belong to the surface they open from and do not cover drawer or
// modal footers. A popover's own dialog carries `data-trigger`; for one that wraps a `Dialog`, see IGNORED_ANCESTORS.
export const DIALOG_SELECTOR = '[role="dialog"]:not([data-trigger]), [role="alertdialog"]';

// Toasts must not count, or they would move themselves; a dialog still animating out does not count either. A
// popover that wraps its own `Dialog` (HeroUI `Popover.Dialog`) puts `data-trigger` on the wrapper, not the dialog.
const IGNORED_ANCESTORS = '[data-sonner-toaster], [data-exiting], [data-trigger]';

/** Whether any drawer or modal dialog is open anywhere in the document. */
export function useIsOverlayOpen(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const update = () =>
      setIsOpen([...document.querySelectorAll(DIALOG_SELECTOR)].some((dialog) => !dialog.closest(IGNORED_ANCESTORS)));
    update();
    // React skips the re-render while the boolean stays the same.
    const observer = new MutationObserver(update);
    // `data-exiting` can come and go on a dialog that stays in the document, e.g. one reopened while it closes.
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['data-exiting'] });
    return () => observer.disconnect();
  }, []);

  return isOpen;
}
