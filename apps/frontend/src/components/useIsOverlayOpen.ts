import { useEffect, useState } from 'react';
import { isOverlayOpen } from './isOverlayOpen';

export { DIALOG_SELECTOR } from './isOverlayOpen';

/** Whether any drawer or modal dialog is open anywhere in the document. */
export function useIsOverlayOpen(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const update = () => setIsOpen(isOverlayOpen());
    update();
    // React skips the re-render while the boolean stays the same.
    const observer = new MutationObserver(update);
    // `data-exiting` can come and go on a dialog that stays in the document, e.g. one reopened while it closes.
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['data-exiting'] });
    return () => observer.disconnect();
  }, []);

  return isOpen;
}
