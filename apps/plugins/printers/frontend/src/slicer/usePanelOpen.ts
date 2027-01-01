import { useState } from 'react';

const KEY = 'attraccess.printers.slicer.panel';

/** In a narrower window the open panel leaves next to nothing of the plate. */
const isWide = () => window.matchMedia?.('(min-width: 1000px)').matches ?? true;

const read = (): boolean => {
  try {
    const kept = localStorage.getItem(KEY);
    return kept === null ? isWide() : kept !== 'closed';
  } catch {
    return isWide();
  }
};

/** Whether the settings panel is open, remembered in this browser. */
export function usePanelOpen(): [boolean, (isOpen: boolean) => void] {
  const [isOpen, setOpen] = useState(read);
  const set = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(KEY, next ? 'open' : 'closed');
    } catch {
      // Not remembered then.
    }
  };
  return [isOpen, set];
}
